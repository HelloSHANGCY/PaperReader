use std::path::Path;

use lopdf::{
    content::{Content, Operation},
    dictionary, text_string, Document, Object, Stream,
};

pub fn write_pdf(path: &Path, title: &str, pages: &[&str]) {
    let mut document = Document::with_version("1.5");
    let page_tree = document.new_object_id();
    let font = document.add_object(dictionary! {
        "Type" => "Font",
        "Subtype" => "Type1",
        "BaseFont" => "Helvetica",
        "Encoding" => "WinAnsiEncoding",
    });
    let resources = document.add_object(dictionary! {
        "Font" => dictionary! { "F1" => font },
    });
    let mut kids = Vec::new();
    for text in pages {
        let content = Content {
            operations: vec![
                Operation::new("BT", vec![]),
                Operation::new("Tf", vec!["F1".into(), 12.into()]),
                Operation::new("Td", vec![72.into(), 700.into()]),
                Operation::new("Tj", vec![Object::string_literal(*text)]),
                Operation::new("ET", vec![]),
            ],
        };
        let stream = document.add_object(Stream::new(dictionary! {}, content.encode().unwrap()));
        let page = document.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => page_tree,
            "Contents" => stream,
        });
        kids.push(Object::Reference(page));
    }
    document.objects.insert(
        page_tree,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Kids" => kids,
            "Count" => i64::try_from(pages.len()).unwrap(),
            "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
            "Resources" => resources,
        }),
    );
    let catalog = document.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => page_tree,
    });
    let info = document.add_object(dictionary! {
        "Title" => text_string(title),
        "Author" => text_string("Jane Doe; 李明"),
    });
    document.trailer.set("Root", catalog);
    document.trailer.set("Info", info);
    document.save(path).unwrap();
}
