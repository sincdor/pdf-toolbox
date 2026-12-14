import { useState } from 'react';
import { ArrowDown, ArrowUp, IndentDecrease, IndentIncrease, Trash2 } from 'lucide-react';
import { useI18n } from '../i18n';
import type { Commit } from '../lib/history';
import { addNode, detectHeadings, effectiveOutline, flattenOutline, hasHiddenOrigin, headingsToTree, indentNode, moveNode, outdentNode, outlineId, removeNode, renameNode, setNodePage, sourceOutlineTree, type OutlineNode, type TextRun } from '../lib/outlineTree';
import type { Doc, Sources } from '../lib/types';
import { Button, Input, Select } from './DesignSystem';
import { Modal } from './Modal';

/** Text runs of the document pages that come from loaded PDFs (blank pages and redacted sources are skipped). */
async function collectRuns(doc: Doc, sources: Sources): Promise<TextRun[]> {
  const runs: TextRun[] = [];
  for (const page of doc.pages) {
    if (page.src === null || doc.sensitiveSources?.includes(page.src)) continue;
    const pdf = sources.get(page.src)?.pdf;
    if (!pdf) continue;
    const pg = await pdf.getPage(page.index + 1);
    const content = await pg.getTextContent();
    const height = pg.view[3] - pg.view[1];
    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const [a, b, , d, e, f] = item.transform as number[];
      const size = Math.hypot(a, b) || Math.abs(d);
      runs.push({ pageId: page.id, text: item.str, size, x: e, y: height - f });
    }
  }
  return runs;
}

export function OutlineDialog({ doc, sources, commit, onClose }: { doc: Doc; sources: Sources; commit: Commit; onClose: () => void }) {
  const { t } = useI18n();
  const o = t.outline;
  const tree = effectiveOutline(doc, sources);
  const [newTitle, setNewTitle] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'running' | 'none' | { done: number }>('idle');
  const rows = flattenOutline(tree);
  const edit = (next: OutlineNode[], key?: string) => commit(d => ({ ...d, outline: next }), key);
  const activePage = doc.pages[0]?.id;
  const add = () => {
    const title = newTitle.trim() || o.add;
    if (!activePage) return;
    const node: OutlineNode = { id: outlineId(), title, pageId: selected ? rows.find(r => r.node.id === selected)?.node.pageId ?? activePage : activePage, children: [] };
    edit(addNode(tree, node, selected ?? undefined)); setNewTitle(''); setSelected(node.id);
  };
  const generate = async () => {
    setStatus('running');
    try {
      const found = headingsToTree(detectHeadings(await collectRuns(doc, sources)), pageId => doc.pages.find(p => p.id === pageId)?.src ?? undefined);
      if (!found.length) { setStatus('none'); return; }
      edit(found); setStatus({ done: flattenOutline(found).length });
    } catch { setStatus('none'); }
  };
  return <Modal title={o.title} onClose={onClose} wide footer={<Button className="primary" onClick={onClose}>{t.common.close}</Button>}>
    <p className="muted small">{o.intro}</p>
    <div className="outline-actions">
      <Input aria-label={o.addPlaceholder} placeholder={o.addPlaceholder} value={newTitle} onChange={e => setNewTitle(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add(); }} />
      <Button onClick={add} disabled={!doc.pages.length}>{o.add}</Button>
      <Button onClick={() => void generate()} disabled={status === 'running'}>{o.fromHeadings}</Button>
      <Button onClick={() => edit(sourceOutlineTree(doc, sources))}>{o.fromFiles}</Button>
      <Button className="danger" onClick={() => edit([])} disabled={!rows.length}>{o.clear}</Button>
    </div>
    <p role="status" className="muted small">{status === 'running' ? o.headingsRunning : status === 'none' ? o.headingsNone : typeof status === 'object' ? o.headingsDone(status.done) : doc.outline && !rows.length ? o.clearHint : ''}</p>
    {hasHiddenOrigin(tree, new Set(doc.sensitiveSources ?? [])) && <p className="muted small" data-outline-redacted>{o.redactedHidden}</p>}
    {!rows.length ? <p className="muted">{o.empty}</p> : <ul className="outline-list" aria-label={o.title}>
      {rows.map(({ node, depth }) => <li key={node.id} className={'outline-row' + (selected === node.id ? ' on' : '')} style={{ paddingLeft: `${depth * 1.25}rem` }} data-depth={depth}>
        <Input aria-label={o.itemLabel(node.title)} value={node.title} onFocus={() => setSelected(node.id)} onChange={e => edit(renameNode(tree, node.id, e.target.value), `outline:${node.id}`)} />
        <Select aria-label={`${o.page}: ${node.title}`} value={node.pageId} onChange={e => edit(setNodePage(tree, node.id, e.target.value))}>
          {doc.pages.map((p, i) => <option key={p.id} value={p.id}>{o.pageN(i + 1)}</option>)}
        </Select>
        <Button onClick={() => edit(moveNode(tree, node.id, -1))} aria-label={`${o.up}: ${node.title}`} title={o.up}><ArrowUp size={14} /></Button>
        <Button onClick={() => edit(moveNode(tree, node.id, 1))} aria-label={`${o.down}: ${node.title}`} title={o.down}><ArrowDown size={14} /></Button>
        <Button onClick={() => edit(indentNode(tree, node.id))} aria-label={`${o.indent}: ${node.title}`} title={o.indent}><IndentIncrease size={14} /></Button>
        <Button onClick={() => edit(outdentNode(tree, node.id))} aria-label={`${o.outdent}: ${node.title}`} title={o.outdent}><IndentDecrease size={14} /></Button>
        <Button className="danger-hover" onClick={() => edit(removeNode(tree, node.id))} aria-label={`${o.remove}: ${node.title}`} title={o.remove}><Trash2 size={14} /></Button>
      </li>)}
    </ul>}
  </Modal>;
}
