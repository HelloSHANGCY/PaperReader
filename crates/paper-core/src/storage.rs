use std::{
    fs::{self, File},
    io::{self, BufReader, Read, Write},
    path::{Path, PathBuf},
};

use sha2::{Digest, Sha256};
use tempfile::NamedTempFile;

use crate::{Author, PaperError, Result};

#[derive(Debug, Clone)]
pub struct ManagedStorage {
    root: PathBuf,
}

#[derive(Debug, Clone)]
pub struct StoredPdf {
    pub file_hash: String,
    pub file_size: u64,
    pub path: PathBuf,
}

impl ManagedStorage {
    pub fn open(root: PathBuf) -> Result<Self> {
        fs::create_dir_all(root.join("storage/pdfs"))?;
        fs::create_dir_all(root.join("storage/thumbnails"))?;
        Ok(Self { root })
    }

    pub fn database_path(&self) -> PathBuf {
        self.root.join("library.db")
    }

    pub fn store_pdf(&self, source_path: &Path) -> Result<StoredPdf> {
        let pdf = self.identify_pdf(source_path)?;
        self.store_identified_pdf(source_path, &pdf)?;
        Ok(pdf)
    }

    pub(crate) fn identify_pdf(&self, source_path: &Path) -> Result<StoredPdf> {
        if !fs::metadata(source_path)?.is_file() {
            return Err(PaperError::InvalidPdf("expected a regular file".into()));
        }
        let mut source = File::open(source_path)?;
        let mut header = Vec::with_capacity(1024);
        Read::by_ref(&mut source)
            .take(1024)
            .read_to_end(&mut header)?;
        if !header.windows(5).any(|bytes| bytes == b"%PDF-") {
            return Err(PaperError::InvalidPdf("missing PDF header".into()));
        }
        let (file_hash, file_size) = hash_stream(header.as_slice().chain(source), io::sink())?;
        let path = self.pdf_path_for_hash(&file_hash);
        Ok(StoredPdf {
            file_hash,
            file_size,
            path,
        })
    }

    /// Return whether this call published the blob.
    pub(crate) fn store_identified_pdf(&self, source_path: &Path, pdf: &StoredPdf) -> Result<bool> {
        match fs::symlink_metadata(&pdf.path) {
            Ok(metadata) if metadata.is_file() => return Ok(false),
            Ok(_) => return Err(io::Error::other("PDF blob path does not point to a file").into()),
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.into()),
        }

        let directory = pdf.path.parent().expect("blob path always has a directory");
        fs::create_dir_all(directory)?;
        let mut staged = NamedTempFile::new_in(directory)?;
        let (hash, size) = hash_stream(File::open(source_path)?, staged.as_file_mut())?;
        if hash != pdf.file_hash || size != pdf.file_size {
            return Err(PaperError::Validation(
                "The source PDF changed during import".into(),
            ));
        }
        staged.as_file().sync_all()?;

        match staged.persist_noclobber(&pdf.path) {
            Ok(_) => Ok(true),
            Err(error)
                if error.error.kind() == io::ErrorKind::AlreadyExists && pdf.path.is_file() =>
            {
                Ok(false)
            }
            Err(error) => Err(error.error.into()),
        }
    }

    /// Invalid hashes map to a reserved path outside the blob directories.
    pub fn pdf_path_for_hash(&self, hash: &str) -> PathBuf {
        let pdfs = self.root.join("storage/pdfs");
        if !valid_hash(hash) {
            return pdfs.join("invalid-hash");
        }
        pdfs.join(&hash[..2]).join(format!("{hash}.pdf"))
    }

    pub fn delete_pdf_blob(&self, hash: &str) -> Result<()> {
        if !valid_hash(hash) {
            return Err(PaperError::Validation("Invalid PDF file hash".into()));
        }
        match fs::remove_file(self.pdf_path_for_hash(hash)) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error.into()),
        }
    }
}

fn valid_hash(hash: &str) -> bool {
    hash.len() == 64
        && hash
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

pub fn compute_sha256_and_size(path: &Path) -> Result<(String, u64)> {
    hash_stream(File::open(path)?, io::sink())
}

fn hash_stream(source: impl Read, mut target: impl Write) -> Result<(String, u64)> {
    let mut reader = BufReader::new(source);
    let mut digest = Sha256::new();
    let mut bytes = [0; 64 * 1024];
    let mut size = 0;
    loop {
        let n = reader.read(&mut bytes)?;
        if n == 0 {
            return Ok((hex::encode(digest.finalize()), size));
        }
        digest.update(&bytes[..n]);
        target.write_all(&bytes[..n])?;
        size += n as u64;
    }
}

pub fn sanitize_export_filename(year: Option<i32>, authors: &[Author], title: &str) -> String {
    let author = authors
        .first()
        .map_or("Unknown", |author| surname(&author.name));
    let mut stem = format!(
        "{} - {author} - {title}",
        year.map_or_else(|| "n.d.".into(), |year| year.to_string())
    );
    stem = stem
        .chars()
        .map(|ch| {
            if ch.is_control() || matches!(ch, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')
            {
                '_'
            } else {
                ch
            }
        })
        .collect();

    let max_len = stem.floor_char_boundary(200);
    format!("{}.pdf", stem[..max_len].trim_end_matches(['.', ' ']))
}

pub(crate) fn surname(name: &str) -> &str {
    match name.split_once(',') {
        Some((family, _)) => family.trim(),
        None => name.split_whitespace().last().unwrap_or(""),
    }
}
