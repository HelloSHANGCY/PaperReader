use std::{
    fs::File,
    io::{self, Read, Seek, SeekFrom},
};

use paper_core::PaperError;
use tauri::{
    http::{header, response, Method, Request, Response, StatusCode},
    Manager, UriSchemeContext, Wry,
};

use crate::state::AppState;

pub(crate) fn handle_request(
    context: UriSchemeContext<'_, Wry>,
    request: Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    match *request.method() {
        Method::OPTIONS => return finish(response(StatusCode::NO_CONTENT), Vec::new()),
        Method::GET | Method::HEAD => {}
        _ => {
            return finish(
                response(StatusCode::METHOD_NOT_ALLOWED)
                    .header(header::ALLOW, "GET, HEAD, OPTIONS"),
                Vec::new(),
            );
        }
    }

    let Some(paper_id) = decode_paper_id(request.uri().path()) else {
        return finish(response(StatusCode::NOT_FOUND), Vec::new());
    };
    let Some(state) = context.app_handle().try_state::<AppState>() else {
        return finish(response(StatusCode::SERVICE_UNAVAILABLE), Vec::new());
    };
    let result = state.service.resolve_pdf_path(&paper_id).and_then(|path| {
        let file = File::open(path)?;
        Ok(serve_pdf(file, &request)?)
    });
    match result {
        Ok(response) => response,
        Err(PaperError::NotFound(_)) => finish(response(StatusCode::NOT_FOUND), Vec::new()),
        Err(PaperError::Io(error)) if error.kind() == io::ErrorKind::NotFound => {
            finish(response(StatusCode::NOT_FOUND), Vec::new())
        }
        Err(error) => {
            tracing::warn!(%paper_id, %error, "Could not serve managed PDF");
            finish(response(StatusCode::INTERNAL_SERVER_ERROR), Vec::new())
        }
    }
}

fn decode_paper_id(path: &str) -> Option<String> {
    let mut bytes = path.strip_prefix('/').unwrap_or(path).bytes();
    let mut decoded = Vec::new();
    while let Some(byte) = bytes.next() {
        let byte = if byte == b'%' {
            let high = char::from(bytes.next()?).to_digit(16)?;
            let low = char::from(bytes.next()?).to_digit(16)?;
            (high * 16 + low) as u8
        } else {
            byte
        };
        decoded.push(byte);
    }
    let id = String::from_utf8(decoded).ok()?;
    if id.is_empty()
        || id.contains(['/', '\\'])
        || id.contains("..")
        || id.chars().any(char::is_control)
    {
        return None;
    }
    Some(id)
}

fn serve_pdf(mut file: File, request: &Request<Vec<u8>>) -> io::Result<Response<Vec<u8>>> {
    let total = file.metadata()?.len();
    if request.method() == Method::HEAD {
        return Ok(finish(pdf_response(StatusCode::OK, total), Vec::new()));
    }

    let values = request.headers().get_all(header::RANGE);
    let mut values = values.iter();
    let Some(value) = values.next() else {
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes)?;
        return Ok(finish(pdf_response(StatusCode::OK, total), bytes));
    };
    let range = value
        .to_str()
        .ok()
        .and_then(|value| parse_range(value, total));
    let (start, end) = match (range, values.next()) {
        (Some(range), None) => range,
        _ => {
            return Ok(finish(
                response(StatusCode::RANGE_NOT_SATISFIABLE)
                    .header(header::ACCEPT_RANGES, "bytes")
                    .header(header::CONTENT_RANGE, format!("bytes */{total}")),
                Vec::new(),
            ));
        }
    };

    let length = end - start + 1;
    file.seek(SeekFrom::Start(start))?;
    let mut bytes = Vec::new();
    file.take(length).read_to_end(&mut bytes)?;
    if bytes.len() as u64 != length {
        return Err(io::Error::new(
            io::ErrorKind::UnexpectedEof,
            "PDF changed while reading",
        ));
    }
    Ok(finish(
        pdf_response(StatusCode::PARTIAL_CONTENT, length).header(
            header::CONTENT_RANGE,
            format!("bytes {start}-{end}/{total}"),
        ),
        bytes,
    ))
}

fn parse_range(value: &str, total: u64) -> Option<(u64, u64)> {
    let last = total.checked_sub(1)?;
    let (unit, range) = value.trim().split_once('=')?;
    if !unit.eq_ignore_ascii_case("bytes") {
        return None;
    }
    let (start, end) = range.split_once('-')?;
    if start.is_empty() {
        let suffix = decimal(end)?;
        return (suffix > 0).then(|| (total.saturating_sub(suffix), last));
    }
    let start = decimal(start)?;
    let end = if end.is_empty() {
        last
    } else {
        decimal(end)?.min(last)
    };
    (start <= end).then_some((start, end))
}

fn decimal(value: &str) -> Option<u64> {
    if value.is_empty() || !value.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    // Oversized starts are unsatisfiable, while oversized suffixes and ends are clamped.
    Some(value.parse().unwrap_or(u64::MAX))
}

fn response(status: StatusCode) -> response::Builder {
    Response::builder()
        .status(status)
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::ACCESS_CONTROL_ALLOW_METHODS, "GET, HEAD, OPTIONS")
        .header(header::ACCESS_CONTROL_ALLOW_HEADERS, "Range")
        .header(
            header::ACCESS_CONTROL_EXPOSE_HEADERS,
            "Accept-Ranges, Content-Range, Content-Length",
        )
}

fn pdf_response(status: StatusCode, length: u64) -> response::Builder {
    response(status)
        .header(header::CONTENT_TYPE, "application/pdf")
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, length.to_string())
}

fn finish(builder: response::Builder, bytes: Vec<u8>) -> Response<Vec<u8>> {
    builder
        .body(bytes)
        .expect("valid static headers and numeric PDF range values")
}

#[cfg(test)]
mod tests {
    use super::{decode_paper_id, parse_range};

    #[test]
    fn decodes_ids_and_rejects_path_components() {
        assert_eq!(decode_paper_id("/paper%20id").as_deref(), Some("paper id"));
        for path in [
            "/", "//a", "/a/b", "/a%2fb", "/a%5Cb", "/%2e%2e", "/%FF", "/%", "/%00",
        ] {
            assert_eq!(decode_paper_id(path), None, "{path}");
        }
    }

    #[test]
    fn parses_single_byte_ranges() {
        assert_eq!(parse_range("bytes=1-1", 10), Some((1, 1)));
        assert_eq!(parse_range("bytes=3-", 10), Some((3, 9)));
        assert_eq!(parse_range("bytes=-2", 10), Some((8, 9)));
        assert_eq!(parse_range("bytes=-20", 10), Some((0, 9)));
        assert_eq!(
            parse_range("bytes=7-9999999999999999999999", 10),
            Some((7, 9))
        );
        for range in [
            "items=0-2",
            "bytes=10-",
            "bytes=3-2",
            "bytes=-0",
            "bytes=+1-",
            "bytes=0-1,3-4",
        ] {
            assert_eq!(parse_range(range, 10), None, "{range}");
        }
        assert_eq!(parse_range("bytes=0-", 0), None);
    }
}
