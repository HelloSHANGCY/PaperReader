import { BookOpen, ClipboardCopy, ExternalLink, PanelRight, RefreshCw, Sparkles, Star, Trash2 } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { Badge, Button, Dialog, EmptyState, Input, ScrollArea, Textarea } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import {
  errorMessage, notifyError, useDeletePapers, useEnrichPaperMetadata, useExportBibtex, useFolders, usePaperDetail,
  useReindexPaper, useRestorePapers, useSetPaperFolders, useSetPaperTags, useTags, useUpdatePaperMetadata,
} from "@/hooks/useLibraryQueries";
import { formatFileSize } from "@/lib/format";
import { openExternalUrl, type Author_Deserialize, type MetadataIdentifier, type PaperDetail_Serialize, type PaperMetadataPatch_Deserialize } from "@/lib/ipc";
import { arxivUrl, doiUrl, fulltextStatusLabels, metadataStatusLabels, readStatusLabels } from "@/lib/paperPresentation";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { flattenFolders } from "@/features/library/libraryView";

function valuesFromPaper(paper: PaperDetail_Serialize) {
  return {
    title: paper.title,
    authors: paper.authors.map(({ name }) => name).join("; "),
    venue: paper.venue ?? "",
    year: paper.year?.toString() ?? "",
    doi: paper.doi ?? "",
    arxivId: paper.arxivId ?? "",
    url: paper.url ?? "",
    abstractText: paper.abstractText ?? "",
  };
}

type FormValues = ReturnType<typeof valuesFromPaper>;

function parseAuthors(value: string, known: PaperDetail_Serialize["authors"]): Author_Deserialize[] {
  return value.split(/[,;，；\n]/u).map((name) => name.trim()).filter(Boolean)
    .map((name) => ({ name, orcid: known.find((author) => author.name === name)?.orcid ?? null }));
}

export function PaperInspector() {
  const paperId = useWorkspaceStore((state) => state.focusedPaperId);
  const toggle = useWorkspaceStore((state) => state.toggleInspector);
  const detail = usePaperDetail(paperId);

  return (
    <aside aria-labelledby="inspector-title" className="flex h-full min-h-0 flex-col bg-surface">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
        <h2 id="inspector-title" className="text-sm font-semibold">文献详情</h2>
        <Button variant="ghost" size="icon" className="size-7 text-muted-foreground"
          aria-label="隐藏文献详情" title="隐藏文献详情" onClick={toggle}>
          <PanelRight aria-hidden="true" />
        </Button>
      </header>
      {!paperId ? <EmptyState className="mt-8" icon={<PanelRight />} title="选择一篇文献" description="查看或编辑元数据与分类。" />
        : detail.isError ? <EmptyState title="无法读取文献详情" description={errorMessage(detail.error)}
          action={<Button variant="outline" size="sm" onClick={() => void detail.refetch()}>重试</Button>} />
        : detail.data ? <InspectorContent key={paperId} paper={detail.data} />
        : <EmptyState role="status" title="正在加载文献详情…" />}
    </aside>
  );
}

function InspectorContent({ paper }: { paper: PaperDetail_Serialize }) {
  const openPaperTab = useWorkspaceStore((state) => state.openPaperTab);
  const copy = useExportBibtex();
  const save = useUpdatePaperMetadata(paper.id);
  const status = useUpdatePaperMetadata(paper.id);
  const remove = useDeletePapers();
  const restore = useRestorePapers();
  const [enrichOpen, setEnrichOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [draft, setDraft] = useState<Partial<FormValues>>({});
  const formId = useId();
  const base = valuesFromPaper(paper);
  const values = { ...base, ...draft };
  const hasEdits = (Object.keys(draft) as (keyof FormValues)[]).some((key) => values[key] !== base[key]);
  const trashed = paper.deletedAt !== null;
  const year = Number(values.year);
  const invalidYear = values.year.trim() !== "" && (!Number.isInteger(year) || year < 0 || year > 9999);

  function input(key: keyof FormValues) {
    return {
      value: values[key],
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const value = event.currentTarget.value;
        setDraft((previous) => ({ ...previous, [key]: value }));
      },
    };
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!values.title.trim() || invalidYear || !hasEdits || save.isPending || trashed) return;

    const patch: PaperMetadataPatch_Deserialize = {};
    const textFields = ["venue", "doi", "arxivId", "url", "abstractText"] as const;
    for (const key of textFields) {
      if (values[key] !== base[key]) patch[key] = values[key].trim() || null;
    }
    if (values.title !== base.title) patch.title = values.title.trim();
    if (values.year !== base.year) patch.year = values.year.trim() ? year : null;
    if (values.authors !== base.authors) patch.authors = parseAuthors(values.authors, paper.authors);
    save.mutate(patch, { onSuccess: () => setDraft({}) });
  }

  return (
    <>
      <ScrollArea aria-label="文献元数据" tabIndex={-1} className="flex-1">
        <div className="space-y-3 border-b border-border p-4">
          <div className="flex flex-wrap gap-1.5">
            {!trashed && (
              <Button size="sm" onClick={() => openPaperTab(paper.id, paper.title, {
                page: paper.lastReadPage, scroll: paper.lastReadScroll ?? undefined,
              })}>
                <BookOpen aria-hidden="true" />打开阅读
              </Button>
            )}
            <Button variant="secondary" size="sm" disabled={copy.isPending} onClick={() => copy.mutate([paper.id])}>
              <ClipboardCopy aria-hidden="true" />复制 BibTeX
            </Button>
            {!trashed && (
              <Button variant="ghost" size="sm" className="text-accent" onClick={() => setEnrichOpen(true)}>
                <Sparkles aria-hidden="true" />联网补全
              </Button>
            )}
          </div>
          {!trashed && (
            <div className="flex flex-wrap items-center gap-2">
              <div role="group" aria-label="阅读状态" className="inline-flex items-center gap-0.5 rounded-md border border-border bg-background p-0.5">
                {(Object.keys(readStatusLabels) as (keyof typeof readStatusLabels)[]).map((value) => (
                  <Button key={value} variant="ghost" size="sm" aria-pressed={paper.readStatus === value}
                    className={cn("h-6 px-2 text-muted-foreground", paper.readStatus === value && "bg-accent/12 text-accent")}
                    disabled={status.isPending}
                    onClick={() => { if (value !== paper.readStatus) status.mutate({ readStatus: value }); }}
                  >
                    {readStatusLabels[value]}
                  </Button>
                ))}
              </div>
              <Button variant="ghost" size="icon" className={cn("size-7 text-muted-foreground", paper.starred && "text-accent")}
                aria-label={paper.starred ? "取消星标" : "添加星标"} aria-pressed={paper.starred} disabled={status.isPending}
                onClick={() => status.mutate({ starred: !paper.starred })}
              >
                <Star aria-hidden="true" className={paper.starred ? "fill-current" : undefined} />
              </Button>
              <Button variant="ghost" size="icon" className="ml-auto size-7 text-destructive"
                aria-label="移入回收站" title="移入回收站" disabled={remove.isPending}
                onClick={() => remove.mutate({ paperIds: [paper.id] })}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </div>
          )}
          {trashed && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" disabled={restore.isPending || remove.isPending}
                onClick={() => restore.mutate([paper.id])}>恢复</Button>
              <Button size="sm" variant="ghost" className="text-destructive" disabled={restore.isPending || remove.isPending}
                onClick={() => { remove.reset(); setConfirm(true); }}>永久删除</Button>
            </div>
          )}
        </div>
        <section className="border-b border-border p-4">
          <h3 className="mb-3 text-sm font-semibold">书目信息</h3>
          <form id={formId} onSubmit={submit}>
            <fieldset disabled={trashed || save.isPending} className="min-w-0 space-y-2.5">
              <Field label="标题">
                <Textarea required rows={2} {...input("title")} className="min-h-0 border-border py-1.5 font-semibold leading-5" />
              </Field>
              <Field label="作者">
                <Input {...input("authors")} />
              </Field>
              <div className="grid grid-cols-[minmax(0,1fr)_5rem] gap-2">
                <Field label="期刊 / 会议"><Input {...input("venue")} /></Field>
                <Field label="年份">
                  <Input inputMode="numeric" {...input("year")} maxLength={4} aria-invalid={invalidYear || undefined} />
                </Field>
              </div>
              {invalidYear && <p role="alert" className="text-xs text-destructive">请输入 0 至 9999 之间的整数年份。</p>}
              <div className="flex items-end gap-1">
                <Field label="DOI"><Input {...input("doi")} /></Field>
                <LinkButton label="打开 DOI" url={values.doi.trim() ? doiUrl(values.doi.trim()) : undefined} />
              </div>
              <div className="flex items-end gap-1">
                <Field label="arXiv ID"><Input {...input("arxivId")} /></Field>
                <LinkButton label="打开 arXiv" url={values.arxivId.trim() ? arxivUrl(values.arxivId.trim()) : undefined} />
              </div>
              <Field label="URL"><Input type="url" {...input("url")} /></Field>
              <Field label="摘要"><Textarea rows={4} {...input("abstractText")} className="border-border text-xs leading-relaxed" /></Field>
            </fieldset>
          </form>
        </section>
        <Membership paper={paper} />
        <TechnicalDetails paper={paper} />
      </ScrollArea>
      {hasEdits && !trashed && (
        <div className="shrink-0 border-t border-border bg-surface-elevated px-4 py-2.5">
          {save.isError && <p role="alert" className="mb-2 text-xs text-destructive">{errorMessage(save.error)}</p>}
          <div className="flex items-center justify-between gap-2">
            <span role="status" className="text-xs text-muted-foreground">有未保存的修改</span>
            <div className="flex gap-1">
              <Button variant="ghost" size="sm" disabled={save.isPending} onClick={() => { save.reset(); setDraft({}); }}>重置</Button>
              <Button type="submit" form={formId} size="sm" disabled={save.isPending || invalidYear || !values.title.trim()}>保存</Button>
            </div>
          </div>
        </div>
      )}
      {enrichOpen && <EnrichDialog paper={paper} onClose={() => setEnrichOpen(false)} />}
      {confirm && (
        <ConfirmDialog open onOpenChange={() => setConfirm(false)} title="永久删除这篇文献？"
          description="文献记录及对应的托管文件将被删除，此操作无法撤销。"
          confirmLabel="永久删除" pending={remove.isPending}
          error={remove.isError ? errorMessage(remove.error) : undefined}
          onConfirm={() => remove.mutate({ paperIds: [paper.id], permanent: true }, { onSuccess: () => setConfirm(false) })}
        />
      )}
    </>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0 flex-1 space-y-1 text-xs font-medium text-muted-foreground [&>input]:h-8 [&>input]:border-border [&>input]:text-xs">
      <span>{label}</span>
      {children}
    </label>
  );
}

function LinkButton({ url, label }: { url?: string; label: string }) {
  return (
    <Button variant="ghost" size="icon" className="size-8 text-accent" aria-label={label} title={label}
      disabled={!url} onClick={() => { if (url) void openExternalUrl(url).catch(notifyError); }}>
      <ExternalLink aria-hidden="true" />
    </Button>
  );
}

function Membership({ paper }: { paper: PaperDetail_Serialize }) {
  const folderQuery = useFolders();
  const tagQuery = useTags();
  const setFolders = useSetPaperFolders();
  const setTags = useSetPaperTags();
  const trashed = paper.deletedAt !== null;
  const folders = flattenFolders(folderQuery.data ?? []);
  const tags = tagQuery.data ?? [];
  const toggle = (ids: string[], id: string) => ids.includes(id) ? ids.filter((current) => current !== id) : [...ids, id];

  return (
    <section className="space-y-3 border-b border-border p-4">
      <h3 className="text-sm font-semibold">分类</h3>
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">文件夹</p>
        <div className="flex flex-wrap gap-1.5">
          {folders.map(({ id, label }) => (
            <MembershipChip key={id} label={label} checked={paper.folderIds.includes(id)}
              disabled={trashed || setFolders.isPending}
              onClick={() => setFolders.mutate({ paperId: paper.id, folderIds: toggle(paper.folderIds, id) })} />
          ))}
          {!folders.length && <span className="text-xs text-muted-foreground">
            {folderQuery.isPending ? "正在加载…" : folderQuery.isError ? "加载失败" : "暂无文件夹"}
          </span>}
        </div>
      </div>
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">标签</p>
        <div className="flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <MembershipChip key={tag.id} label={tag.name} color={tag.color} checked={paper.tagIds.includes(tag.id)}
              disabled={trashed || setTags.isPending}
              onClick={() => setTags.mutate({ paperId: paper.id, tagIds: toggle(paper.tagIds, tag.id) })} />
          ))}
          {!tags.length && <span className="text-xs text-muted-foreground">
            {tagQuery.isPending ? "正在加载…" : tagQuery.isError ? "加载失败" : "暂无标签"}
          </span>}
        </div>
      </div>
    </section>
  );
}

function MembershipChip({ label, color, checked, disabled, onClick }: {
  label: string;
  color?: string;
  checked: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" aria-pressed={checked} disabled={disabled} onClick={onClick} title={label}
      className="inline-flex max-w-full cursor-pointer rounded-full enabled:hover:ring-1 enabled:hover:ring-accent disabled:cursor-default">
      <Badge color={checked ? color : undefined}
        className={cn("border-dashed bg-transparent", checked && "border-solid bg-accent/12 text-accent", checked && color && "bg-none")}
      >{!checked && color && <span aria-hidden="true" className="mr-1.5 inline-block size-1.5 rounded-full" style={{ backgroundColor: color }} />}{label}</Badge>
    </button>
  );
}

function TechnicalDetails({ paper }: { paper: PaperDetail_Serialize }) {
  const reindex = useReindexPaper();
  const rows = [
    ["原始文件", paper.originalFilename],
    ["页数", paper.pageCount || "—"],
    ["文件大小", paper.fileSize === null ? "—" : formatFileSize(paper.fileSize)],
    ["SHA-256", <span title={paper.fileHash} className="font-mono">{paper.fileHash.slice(0, 12)}</span>],
    ["元数据", metadataStatusLabels[paper.metadataStatus]],
    ["正文索引", fulltextStatusLabels[paper.fulltextStatus]],
  ] as const;

  return (
    <section className="space-y-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">文件与索引</h3>
        <Button variant="ghost" size="sm" className="text-accent" disabled={reindex.isPending || paper.deletedAt !== null}
          onClick={() => reindex.mutate(paper.id)}>
          <RefreshCw aria-hidden="true" className={reindex.isPending ? "motion-safe:animate-spin" : undefined} />
          {reindex.isPending ? "索引中…" : "重新索引"}
        </Button>
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-xs">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="wrap-anywhere tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function EnrichDialog({ paper, onClose }: { paper: PaperDetail_Serialize; onClose: () => void }) {
  const [kind, setKind] = useState<"doi" | "arxiv">(paper.arxivId && !paper.doi ? "arxiv" : "doi");
  const [identifiers, setIdentifiers] = useState({ doi: paper.doi ?? "", arxiv: paper.arxivId ?? "" });
  const [force, setForce] = useState(false);
  const enrich = useEnrichPaperMetadata();
  const value = identifiers[kind].trim();

  return (
    <Dialog open onOpenChange={() => { if (!enrich.isPending) onClose(); }} title="联网补全" closeLabel="关闭联网补全">
      <form className="space-y-4" onSubmit={(event) => {
        event.preventDefault();
        if (!value || enrich.isPending) return;
        const identifier: MetadataIdentifier = kind === "doi" ? { doi: value } : { arxiv: value };
        enrich.mutate({ paperId: paper.id, identifier, force }, { onSuccess: onClose });
      }}>
        <div role="group" aria-label="标识符类型" className="flex gap-1">
          <Button variant={kind === "doi" ? "secondary" : "ghost"} size="sm" aria-pressed={kind === "doi"}
            onClick={() => setKind("doi")}>DOI</Button>
          <Button variant={kind === "arxiv" ? "secondary" : "ghost"} size="sm" aria-pressed={kind === "arxiv"}
            onClick={() => setKind("arxiv")}>arXiv</Button>
        </div>
        <Field label={kind === "doi" ? "DOI" : "arXiv ID"}>
          <Input autoFocus required value={identifiers[kind]} onChange={(event) => {
            const next = event.currentTarget.value;
            setIdentifiers((current) => ({ ...current, [kind]: next }));
          }} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="accent-accent" checked={force} onChange={(event) => setForce(event.target.checked)} />
          覆盖手动编辑的元数据
        </label>
        {enrich.isError && <p role="alert" className="text-sm text-destructive">{errorMessage(enrich.error)}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={enrich.isPending} onClick={onClose}>取消</Button>
          <Button type="submit" disabled={enrich.isPending || !value}>{enrich.isPending ? "正在补全…" : "补全元数据"}</Button>
        </div>
      </form>
    </Dialog>
  );
}
