use serde::{Deserialize, Deserializer, Serialize};
use specta::Type;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Author {
    pub name: String,
    pub orcid: Option<String>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum ReadStatus {
    #[default]
    Unread,
    Reading,
    Read,
}

impl ReadStatus {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Unread => "unread",
            Self::Reading => "reading",
            Self::Read => "read",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum MetadataStatus {
    Pending,
    Enriched,
    Manual,
    Failed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum FulltextStatus {
    Pending,
    Indexed,
    Failed,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum PaperSortBy {
    #[default]
    AddedAt,
    UpdatedAt,
    Year,
    Title,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum SortOrder {
    Asc,
    #[default]
    Desc,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PaperSummary {
    pub id: String,
    pub file_hash: String,
    pub file_size: f64,
    pub original_filename: String,
    pub title: String,
    pub authors: Vec<Author>,
    pub venue: Option<String>,
    pub year: Option<i32>,
    pub doi: Option<String>,
    pub arxiv_id: Option<String>,
    pub page_count: u32,
    pub read_status: ReadStatus,
    pub last_read_page: u32,
    pub last_read_scroll: f64,
    pub starred: bool,
    pub metadata_status: MetadataStatus,
    pub fulltext_status: FulltextStatus,
    pub folder_ids: Vec<String>,
    pub tag_ids: Vec<String>,
    pub added_at: f64,
    pub updated_at: f64,
    pub deleted_at: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PaperDetail {
    pub id: String,
    pub file_hash: String,
    pub file_size: f64,
    pub original_filename: String,
    pub title: String,
    pub authors: Vec<Author>,
    pub venue: Option<String>,
    pub year: Option<i32>,
    pub doi: Option<String>,
    pub arxiv_id: Option<String>,
    pub page_count: u32,
    pub read_status: ReadStatus,
    pub last_read_page: u32,
    pub last_read_scroll: f64,
    pub starred: bool,
    pub metadata_status: MetadataStatus,
    pub fulltext_status: FulltextStatus,
    pub folder_ids: Vec<String>,
    pub tag_ids: Vec<String>,
    pub added_at: f64,
    pub updated_at: f64,
    pub deleted_at: Option<f64>,
    pub abstract_text: Option<String>,
    pub url: Option<String>,
    pub folders: Vec<FolderSummary>,
    pub tags: Vec<TagItem>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PaperListQuery {
    #[serde(default)]
    #[specta(optional)]
    pub folder_id: Option<String>,
    #[serde(default)]
    #[specta(optional)]
    pub tag_id: Option<String>,
    #[serde(default)]
    #[specta(optional)]
    pub read_status: Option<ReadStatus>,
    #[serde(default)]
    #[specta(optional)]
    pub starred_only: bool,
    #[serde(default)]
    #[specta(optional)]
    pub include_deleted: bool,
    #[serde(default)]
    #[specta(optional)]
    pub only_deleted: bool,
    #[serde(default)]
    #[specta(optional)]
    pub sort_by: PaperSortBy,
    #[serde(default)]
    #[specta(optional)]
    pub sort_order: SortOrder,
    #[serde(default)]
    #[specta(optional)]
    pub limit: Option<u32>,
    #[serde(default)]
    #[specta(optional)]
    pub offset: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PaperListResponse {
    pub items: Vec<PaperSummary>,
    pub total: u32,
}

/// Omit a field to keep it unchanged. Send null to clear nullable metadata.
#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PaperMetadataPatch {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[specta(optional)]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[specta(optional)]
    pub authors: Option<Vec<Author>>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "present"
    )]
    #[specta(optional, type = Option<String>)]
    pub abstract_text: Option<Option<String>>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "present"
    )]
    #[specta(optional, type = Option<String>)]
    pub venue: Option<Option<String>>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "present"
    )]
    #[specta(optional, type = Option<i32>)]
    pub year: Option<Option<i32>>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "present"
    )]
    #[specta(optional, type = Option<String>)]
    pub doi: Option<Option<String>>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "present"
    )]
    #[specta(optional, type = Option<String>)]
    pub arxiv_id: Option<Option<String>>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "present"
    )]
    #[specta(optional, type = Option<String>)]
    pub url: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[specta(optional)]
    pub starred: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[specta(optional)]
    pub read_status: Option<ReadStatus>,
}

fn present<'de, D, T>(deserializer: D) -> Result<Option<T>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    T::deserialize(deserializer).map(Some)
}

impl PaperMetadataPatch {
    pub(crate) fn has_bibliography(&self) -> bool {
        self.title.is_some()
            || self.authors.is_some()
            || self.abstract_text.is_some()
            || self.venue.is_some()
            || self.year.is_some()
            || self.doi.is_some()
            || self.arxiv_id.is_some()
            || self.url.is_some()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum MetadataIdentifier {
    Doi(String),
    Arxiv(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum ImportStatus {
    Imported,
    Duplicate,
    Failed,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ImportItemResult {
    pub source_path: String,
    pub status: ImportStatus,
    pub paper: Option<PaperSummary>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ImportBatchResult {
    pub imported: u32,
    pub duplicates: u32,
    pub failed: u32,
    pub items: Vec<ImportItemResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FolderSummary {
    pub id: String,
    pub parent_id: Option<String>,
    pub name: String,
    pub sort_order: u32,
    pub paper_count: u32,
    pub created_at: f64,
    pub updated_at: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FolderNode {
    pub id: String,
    pub parent_id: Option<String>,
    pub name: String,
    pub sort_order: u32,
    pub paper_count: u32,
    pub children: Vec<FolderNode>,
    pub created_at: f64,
    pub updated_at: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TagItem {
    pub id: String,
    pub name: String,
    pub color: String,
    pub paper_count: u32,
    pub created_at: f64,
    pub updated_at: f64,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum SearchScope {
    #[default]
    All,
    Metadata,
    Fulltext,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SearchQuery {
    pub query: String,
    #[serde(default)]
    #[specta(optional)]
    pub folder_id: Option<String>,
    #[serde(default)]
    #[specta(optional)]
    pub tag_id: Option<String>,
    #[serde(default)]
    #[specta(optional)]
    pub scope: SearchScope,
    #[serde(default)]
    #[specta(optional)]
    pub limit: Option<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum SearchHitType {
    Metadata,
    Page,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub paper_id: String,
    pub paper_title: String,
    pub authors: Vec<Author>,
    pub year: Option<i32>,
    pub venue: Option<String>,
    pub hit_type: SearchHitType,
    pub page_num: u32,
    pub snippet: String,
    /// Relevance, with greater scores ranked first.
    pub score: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SearchResponse {
    pub query: String,
    pub hits: Vec<SearchHit>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LibraryStats {
    pub total_papers: u32,
    pub unread_papers: u32,
    pub reading_papers: u32,
    pub read_papers: u32,
    pub starred_papers: u32,
    pub trash_papers: u32,
    pub indexed_papers: u32,
    pub total_folders: u32,
    pub total_tags: u32,
    pub total_storage_bytes: f64,
}
