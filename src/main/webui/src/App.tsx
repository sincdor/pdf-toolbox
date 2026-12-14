import { deletePack } from './lib/translationPacks';
import { TranslationPacks } from './components/TranslationPacks';
import { isHeifFile } from './lib/heif';
import { SegmentedControl } from './components/DesignSystem';
import { ChoiceRow } from './components/DesignSystem';
import { exportDocumentKey } from './lib/exportState';
import { toolLaunch } from './lib/toolLaunch';
import { AppShell, Header, ToolCard, ToolSearch, StableText, Button, Input } from './components/DesignSystem';
import { CompareDialog } from './components/CompareDialog';
import { ArrowLeft, Download, FileDown, FileUp, Languages, MoreHorizontal, Settings, Pencil, LayoutGrid, Monitor, Moon, PenLine, Redo2, Signature as SignatureIcon, Sparkles, Sun, Undo2 } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
const ReceiptsDialog = lazy(() => import('./components/ReceiptsDialog'));
import { PropertiesDialog } from './components/PropertiesDialog';
import { OutlineDialog } from './components/OutlineDialog';
import { SignatureVerifyDialog } from './components/SignatureVerifyDialog';
import { DecorationsDialog } from './components/DecorationsDialog';
import { Editor } from './components/Editor';
import { ExportDialog } from './components/ExportDialog';
import { ImagesDialog } from './components/ImagesDialog';
import { HelpMenu, ShortcutsDialog } from './components/HelpMenu';
import { PrivacyBadge, PrivacyPanel } from './components/Privacy';
import { PhotoScanDialog } from './components/PhotoScanDialog';
import { IdCopyDialog } from './components/IdCopyDialog';
import { BatchDialog, loadBatchRecipes } from './components/BatchDialog';
import { RECIPE_STORAGE_KEY, recipeSnapshotForEvent } from './lib/batchRecipeStorage';
import { inputFingerprint } from './lib/compareSafety';
import type { Recipe } from './lib/recipes';
import { MergeDialog } from './components/MergeDialog';
import { Organizer } from './components/Organizer';
import { PasswordDialog } from './components/PasswordDialog';
import { SplitDialog } from './components/SplitDialog';
import { markAllToursSeen, markTourSeen, Tour, tourSeen, type TourId } from './components/Tour';
import { useI18n, type Lang } from './i18n';
import { pt, en } from './i18n/messages';
import { makeDemoFiles, sampleSignatureCanvas } from './lib/demo';
import { AppError, errorText } from './lib/errors';
import { historySourceIds, useHistory } from './lib/history';
import { ocrResults } from './lib/ocr';
import { importQueue } from './lib/importQueue';
import { useTheme, type Theme } from './lib/theme';
import { DEFAULT_INK, clearSignatureCache, loadSignatures, saveSignatures, signatureFrom, type Signature } from './lib/signatures';
import { isImageFile, isPdfFile, loadSource, loadSourceFromFile } from './lib/sources';
import type { InkStyle, PageRef, Sources } from './lib/types';
import { baseName, loadImage } from './lib/util';
import { isSignature, loadCity, loadDateFormat } from './lib/marks';
import { hasRedaction, redactedPageIds } from './lib/redact';
import { emptyDoc, insertPages, removePlacements, uid } from './lib/workspace';
import { browserSavingEnabled, clearKeys, DEFAULT_SESSION_SETTINGS, deserializeSession, LEGACY_SIGS, OPT_IN, serializeSession, sessionSnapshot, sessionStore, snapshotWithArchived, startChoice, storageCoordinator, type SavedSession } from './lib/storage';
import { Modal } from './components/Modal';
import { WorkflowShell } from './components/WorkflowShell';
import { runLaunch } from './pwa/launch';
import { Thumb } from './components/Thumb';
import { canOpenTool, parseEmbedParams, type EmbedTool } from './lib/embed';
import { releaseThumbs } from './lib/render';
import { startIdCopy } from './lib/idCopyStart';
import { BACKUP_LIMIT, backupConsent, backupSession, backupSettings, backupSignatures, commitBackupStorage, makeBackup, mergeBackupSignatures, parseBackup, pendingBackupWorkspace, validateBackupSources, type Backup } from './lib/backup';
import { searchTools, type ToolAction } from './lib/toolRegistry';

const embed = parseEmbedParams(window.location.search);

type Mode = 'organize' | 'sign';
interface InstallPrompt extends Event { prompt(): Promise<void> }
interface LaunchParams { files: { getFile(): Promise<File> }[] }
interface LaunchWindow extends Window { launchQueue?: { setConsumer(consumer: (params: LaunchParams) => void): void } }

export interface ToastAction { label: string; run: () => void }
export type ToastFn = (text: string, action?: ToastAction) => void;

export default function App() {
  const { t, lang, setLang } = useI18n();
  const [theme, setTheme] = useTheme();
  const sources = useRef<Sources>(new Map()).current;
  const { doc, historyDocs, commit, reset, undo, redo, canUndo, canRedo } = useHistory(emptyDoc);
  const [importVersion, setImportVersion] = useState(0);
  const imports = useRef(importQueue(() => setImportVersion(v => v + 1))).current;
  const enqueueImport = imports.run;
  const docRef = useRef(doc); docRef.current = doc;
  const [editorRequest, setEditorRequest] = useState<{ tool: 'text' | 'signature' | 'redact' } | null>(null);
  const [mode, setMode] = useState<Mode>('organize');
  const [, setActiveTool] = useState<EmbedTool>(embed.tool ?? 'organize');
  const [view, setView] = useState<'home' | Mode>('home');
  const [toolQuery, setToolQuery] = useState('');
  const [saving, setSaving] = useState(browserSavingEnabled);
  const [batchRecipes, setBatchRecipesState] = useState<Recipe[]>(() => loadBatchRecipes(browserSavingEnabled()));
  const batchRecipesRef = useRef(batchRecipes);
  const setBatchRecipes: React.Dispatch<React.SetStateAction<Recipe[]>> = value => {
    const next = typeof value === 'function' ? value(batchRecipesRef.current) : value;
    batchRecipesRef.current = next;
    setBatchRecipesState(next);
    try { if (browserSavingEnabled()) localStorage.setItem(RECIPE_STORAGE_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
  };
  const [settings, setSettings] = useState(() => ({ city: loadCity(), dateFmt: loadDateFormat() }));
  const store = useRef(storageCoordinator(sessionStore, browserSavingEnabled)).current;
  const restoringBackup = useRef(false);
  const restoreConsent = useRef(backupConsent(browserSavingEnabled)).current;
  const blockedDoc = useRef<typeof doc | null>(null);
  const savingRef = useRef(saving);
  const [ready, setReady] = useState(false);
  const [saved, setSaved] = useState<SavedSession | null>(null);
  const savedRef = useRef(saved); savedRef.current = saved;
  const [prompt, setPrompt] = useState<'legacy' | 'signature' | null>(null);
  const [choice, setChoice] = useState<null | ((value: 'add' | 'new' | 'cancel') => void)>(null);
  const [keepPrefs, setKeepPrefs] = useState(true);
  const [backupPreview, setBackupPreview] = useState<Backup | null>(null);
  const [backupMode, setBackupMode] = useState<'merge' | 'replace'>('merge');
  const backupInput = useRef<HTMLInputElement>(null);
  const [recoveryNotice, setRecoveryNotice] = useState(() => { try { return !localStorage.getItem('pdf-toolbox.recovery-notice') && !localStorage.getItem(OPT_IN) && !localStorage.getItem(LEGACY_SIGS) && !localStorage.getItem('pdf-toolbox.tours.v1') && !localStorage.getItem('pdf-toolbox.theme'); } catch { return false; } });
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [workspaceVersion, setWorkspaceVersion] = useState(0);
  const replaceIdCopy = useRef(false);
  const intent = useRef<ToolAction>(embed.tool ?? 'organize');
  const [launchAction, setLaunchAction] = useState<ToolAction>(embed.tool ?? 'organize');
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [sigs, setSigs] = useState<Signature[]>([]);
  const archivedSigs = useRef<Signature[]>([]);
  const allSigs = [...sigs, ...archivedSigs.current];
  const [saveSigs, setSaveSigs] = useState(() => { try { return localStorage.getItem('pdf-toolbox.signature-consent') === 'true'; } catch { return false; } });
  const [activeSigId, setActiveSigId] = useState<string | null>(() => sigs[0]?.id ?? null);
  const [ink, setInk] = useState<InkStyle>(DEFAULT_INK);
  const [dialog, setDialog] = useState<null | 'export' | 'compress' | 'split' | 'images' | 'shortcuts' | 'decorations' | 'properties' | 'idCopy' | 'merge' | 'batch' | 'settings' | 'compare' | 'outline' | 'verify'>(null);
  const [tour, setTour] = useState<TourId | null>(null);
  const [passwordRequest, setPasswordRequest] = useState<{ name: string; incorrect: boolean; resolve: (password: string | null) => void } | null>(null);
  const [receiptsOpen, setReceiptsOpen] = useState(false);
  const [heifRequest, setHeifRequest] = useState<{ resolve: (all: boolean | null) => void } | null>(null);
  const [scanRequest, setScanRequest] = useState<{ file: File; resolve: (value: Uint8Array | null | undefined) => void } | null>(null);
  const importAbort = useRef<AbortController | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [importReports, setImportReports] = useState<{ name: string; text: string; error?: boolean }[]>([]);
  const [focusPageId, setFocusPageId] = useState<string | null>(null);
  const [exported, setExported] = useState(false);
  const [toastMsg, setToastMsg] = useState<{ text: string; id: number; action?: ToastAction } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const insertAt = useRef<number | undefined>(undefined);
  useEffect(() => { const input = fileRef.current; const cancel = () => { intent.current = 'organize'; }; input?.addEventListener('cancel', cancel); return () => input?.removeEventListener('cancel', cancel); }, []);
  const [installPrompt, setInstallPrompt] = useState<InstallPrompt | null>(null);
  const [confirmUpdate, setConfirmUpdate] = useState(false);
  const [updateWorker, setUpdateWorker] = useState<ServiceWorker | null>(null);
  const [launches, setLaunches] = useState<LaunchParams[]>([]);
  const launchBusy = useRef(false);

  useEffect(() => {
    const onInstall = (event: Event) => { event.preventDefault(); setInstallPrompt(event as InstallPrompt); };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener('beforeinstallprompt', onInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => { window.removeEventListener('beforeinstallprompt', onInstall); window.removeEventListener('appinstalled', onInstalled); };
  }, []);
  useEffect(() => {
    (window as LaunchWindow).launchQueue?.setConsumer(params => {
      if (params.files.length) setLaunches(queue => [...queue, params]);
    });
  }, []);
  useEffect(() => {
    if (embed.embedded || import.meta.env.DEV || !('serviceWorker' in navigator)) return;
    let disposed = false;
    let registration: ServiceWorkerRegistration | undefined;
    const onUpdate = () => {
      const worker = registration?.installing;
      worker?.addEventListener('statechange', () => {
        if (!disposed && worker.state === 'installed' && navigator.serviceWorker.controller) setUpdateWorker(worker);
      });
    };
    void navigator.serviceWorker.register('/sw.js').then(reg => {
      if (disposed) return;
      registration = reg;
      if (reg.waiting && navigator.serviceWorker.controller) setUpdateWorker(reg.waiting);
      reg.addEventListener('updatefound', onUpdate);
    }).catch(() => { /* The app still works without offline installation. */ });
    return () => { disposed = true; registration?.removeEventListener('updatefound', onUpdate); };
  }, []);

  const toast: ToastFn = useCallback((text, action) => setToastMsg({ text, id: Date.now(), action }), []);
  useEffect(() => {
    if (!toastMsg) return;
    const h = setTimeout(() => setToastMsg(null), toastMsg.action ? 7000 : 4000);
    return () => clearTimeout(h);
  }, [toastMsg]);

  useEffect(() => {
    if (!loading && importReports.length === 1 && !importReports[0].error) { toast(importReports[0].text); setImportReports([]); }
  }, [loading, importReports, toast]);

  const storageError = useCallback(() => toast(errorText(new AppError(t => t.storage.failure), t)), [toast, t]);
  useEffect(() => {
    const legacy = loadSignatures();
    if (!saving && legacy.length) { setSigs(legacy); setActiveSigId(legacy[0].id); if (!saveSigs) setPrompt('legacy'); }
    if (!saving) { setReady(true); return; }
    sessionStore.read().then(value => {
      if (value) { const v = deserializeSession(value); archivedSigs.current = v.archivedSigs ?? []; if (v.doc.pages.length) setSaved(v); setSigs(v.sigs); setActiveSigId(v.sigs[0]?.id ?? null); if (v.ink) setInk(v.ink); setSettings(v.settings); }
      else if (legacy.length) { setSigs(legacy); setActiveSigId(legacy[0].id); }
    }).catch(storageError).finally(() => setReady(true));
  }, []);
  useEffect(() => { if (ready && saveSigs && localStorage.getItem('pdf-toolbox.signature-consent') === 'true' && !saveSignatures(sigs)) storageError(); }, [ready, saveSigs, sigs, storageError]);
  const saveNow = useCallback(() => {
    if (!ready || restoringBackup.current || !savingRef.current || !browserSavingEnabled()) return;
    const value = snapshotWithArchived(sessionSnapshot(doc, savedRef.current, !!blockedDoc.current, sources, sigs, ink, settings), archivedSigs.current);
    void store.write(value).catch(storageError);
  }, [ready, saving, saved, doc, sources, sigs, ink, settings, storageError, store]);
  useEffect(() => { if (blockedDoc.current && blockedDoc.current !== doc) blockedDoc.current = null; }, [doc]);
  useEffect(() => { const h = setTimeout(saveNow, 1500); return () => clearTimeout(h); }, [saveNow]);
  useEffect(() => {
    const flush = () => { if (document.visibilityState === 'hidden') saveNow(); };
    document.addEventListener('visibilitychange', flush); window.addEventListener('pagehide', saveNow);
    return () => { document.removeEventListener('visibilitychange', flush); window.removeEventListener('pagehide', saveNow); };
  }, [saveNow]);
  useEffect(() => {
    const sync = (e: StorageEvent) => {
      if (e.key === OPT_IN || e.key === null) { if (e.newValue !== 'true') { restoreConsent.invalidate(); store.invalidate(); } const on = browserSavingEnabled(); savingRef.current = on; setSaving(on); if (!on) { setSaved(null); void store.clear().catch(storageError); void Promise.all([deletePack('pten'), deletePack('enpt')]).catch(storageError); } }
      try {
        const recipes = recipeSnapshotForEvent(e.key, OPT_IN, browserSavingEnabled(), localStorage.getItem(RECIPE_STORAGE_KEY));
        if (recipes) { batchRecipesRef.current = recipes; setBatchRecipesState(recipes); }
      } catch { /* storage unavailable */ }
      if (e.key === 'pdf-toolbox.signature-consent' || e.key === null) setSaveSigs(localStorage.getItem('pdf-toolbox.signature-consent') === 'true');
    };
    window.addEventListener('storage', sync); return () => window.removeEventListener('storage', sync);
  }, [store, storageError, restoreConsent]);
  const setSavingPolicy = (on: boolean) => {
    try { if (on) { localStorage.setItem(OPT_IN, 'true'); localStorage.setItem(RECIPE_STORAGE_KEY, JSON.stringify(batchRecipesRef.current)); } else { restoreConsent.invalidate(); localStorage.removeItem(OPT_IN); ['pdf-toolbox.dateCity', 'pdf-toolbox.dateFormat', 'pdf-toolbox.ink.v1', 'pdf-toolbox.recipes.v1'].forEach(k => localStorage.removeItem(k)); void store.clear().catch(storageError); void Promise.all([deletePack('pten'), deletePack('enpt')]).catch(storageError); setSaved(null); } savingRef.current = on; setSaving(on); } catch { storageError(); }
  };
  const dismissRecovery = () => { setRecoveryNotice(false); try { localStorage.setItem('pdf-toolbox.recovery-notice', '1'); } catch { /* Storage unavailable. */ } };
  const readPreferences = (): Backup['preferences'] => {
    const get = (key: string) => localStorage.getItem(`pdf-toolbox.${key}`);
    const json = (key: string) => { const v = get(key); return v ? JSON.parse(v) : undefined; };
    return { ...(get('lang') ? { lang: get('lang') as 'pt' | 'en' } : {}), ...(get('theme') ? { theme: get('theme') as 'light' | 'dark' } : {}), ...(get('tours.v1') ? { tours: json('tours.v1') } : {}), ...(saving && get('dateCity') !== null ? { city: get('dateCity')! } : {}), ...(saving && get('dateFormat') ? { dateFormat: get('dateFormat') as 'short' | 'long' } : {}), ...(saving && get('ink.v1') ? { ink: json('ink.v1') } : {}) };
  };
  const downloadBackup = async () => {
    try {
      const value = saving ? await sessionStore.read() ?? null : null;
      const backup = makeBackup(backupSignatures(saveSigs, saveSigs ? loadSignatures() : [], value), readPreferences(), value);
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: 'application/json' }));
      const a = document.createElement('a'); a.href = url; a.download = 'pdf-toolbox-backup-v1.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { toast(errorText(e instanceof AppError ? e : new AppError(t => t.storage.failure), t)); }
  };
  const importBackup = async () => {
    if (!backupPreview || !saving || restoringBackup.current) return;
    restoringBackup.current = true;
    const allowed = restoreConsent.capture();
    try {
      if (!allowed()) throw new Error();
      const replace = backupMode === 'replace';
      const imported = backupSession(backupPreview.session);
      const current = await sessionStore.read() ?? null;
      if (!allowed()) throw new Error();
      const session = replace ? imported : (current?.doc.pages.length ? current : imported ?? current);
      const used = new Set(historyDocs.flatMap(d => d.placements.map(p => p.sigId)));
      const oldAssets = [...sigs, ...archivedSigs.current];
      const combined = replace ? backupPreview.signatures.map(s => used.has(s.id) ? oldAssets.find(old => old.id === s.id) ?? s : s) : mergeBackupSignatures(sigs, backupPreview.signatures);
      const retainedAssets = oldAssets.filter(s => used.has(s.id) && !combined.some(item => item.id === s.id));
      const p = backupPreview.preferences;
      const entries: [string, string | undefined][] = [['lang', p.lang], ['theme', p.theme], ['tours.v1', p.tours && JSON.stringify(p.tours)], ['dateCity', p.city], ['dateFormat', p.dateFormat], ['ink.v1', p.ink && JSON.stringify(p.ink)]];
      const changes: [string, string | null][] = entries.flatMap(([key, value]) => {
        const full = `pdf-toolbox.${key}`;
        return replace || localStorage.getItem(full) === null ? [[full, value ?? null] as [string, string | null]] : [];
      });
      const proposed = (key: string) => changes.find(([name]) => name === `pdf-toolbox.${key}`)?.[1] ?? (changes.some(([name]) => name === `pdf-toolbox.${key}`) ? null : localStorage.getItem(`pdf-toolbox.${key}`));
      const effectivePreferences = replace ? p : { ...p,
        city: proposed('dateCity') ?? p.city,
        dateFormat: (proposed('dateFormat') as 'short' | 'long' | null) ?? p.dateFormat,
        ink: proposed('ink.v1') ? JSON.parse(proposed('ink.v1')!) : p.ink };
      const restoredSettings = backupSettings(backupMode, current, imported, effectivePreferences, { settings: DEFAULT_SESSION_SETTINGS, ink: DEFAULT_INK });
      const storedSession = session && { ...session, sigs: combined, ...restoredSettings, archivedSigs: [...(session.archivedSigs ?? []), ...[...session.sigs, ...retainedAssets].filter(s => !combined.some(a => a.id === s.id) && !(session.archivedSigs ?? []).some(a => a.id === s.id))] };
      makeBackup(combined, effectivePreferences, storedSession);
      changes.push(['pdf-toolbox.signature-consent', 'true'], [LEGACY_SIGS, JSON.stringify(combined)]);
      store.invalidate();
      await commitBackupStorage(localStorage, changes, () => storedSession ? store.replace(storedSession) : store.clear(), allowed);
      blockedDoc.current = replace && !storedSession?.doc.pages.length ? docRef.current : null;
      savedRef.current = pendingBackupWorkspace(backupMode, session, imported, savedRef.current) ? storedSession : null;
      archivedSigs.current = storedSession?.archivedSigs ?? retainedAssets;
      setSaved(savedRef.current);
      setSaveSigs(true); setSigs(combined); setActiveSigId(combined[0]?.id ?? null); clearSignatureCache();
      const language = localStorage.getItem('pdf-toolbox.lang'); if (language === 'pt' || language === 'en') setLang(language);
      const nextTheme = localStorage.getItem('pdf-toolbox.theme'); if (nextTheme === 'light' || nextTheme === 'dark') setTheme(nextTheme); else if (replace) setTheme('system');
      setSettings(restoredSettings.settings); setInk(restoredSettings.ink);
      setBackupPreview(null); dismissRecovery(); toast(t.backup.success);
    } catch (e) { toast(errorText(e instanceof AppError ? e : new AppError(t => t.storage.failure), t)); }
    finally { restoringBackup.current = false; }
  };
  const deleteSession = () => {
    blockedDoc.current = doc;
    setSaved(null);
    if (saving) void store.replace(serializeSession(emptyDoc, sources, sigs, ink, settings)).catch(storageError);
  };
  const askChoice = () => new Promise<'add' | 'new' | 'cancel'>(resolve => setChoice(() => resolve));
  const chooseStart = async () => startChoice(docRef.current.pages.length > 0, docRef.current.pages.length ? await askChoice() : 'new');
  const openIdCopy = () => { void enqueueImport(() => startIdCopy(chooseStart, replace => { replaceIdCopy.current = replace; setActiveTool('idcopy'); setDialog('idCopy'); })); };
  const restore = () => enqueueImport(async () => {
    if (!saved) return;
    try {
      for (const item of saved.sources) { const source = await loadSource(item.bytes, item.name, (name, incorrect) => new Promise(resolve => setPasswordRequest({ name, incorrect, resolve }))); sources.set(item.id, { ...source, id: item.id, originalFingerprint: item.originalFingerprint }); }
      commit(() => saved.doc); setWorkspaceVersion(v => v + 1); setSettings(saved.settings); setSaved(null); setMode('organize'); setView('organize');
    } catch (e) { toast(errorText(e, t)); }
  });

  useEffect(() => {
    setSelection((sel) => {
      const ids = new Set(doc.pages.map((p) => p.id));
      const next = new Set([...sel].filter((id) => ids.has(id)));
      return next.size === sel.size ? sel : next;
    });
  }, [doc.pages]);

  useEffect(() => {
    if (imports.busy) return;
    const used = historySourceIds(historyDocs);
    for (const [id, source] of sources) if (!used.has(id)) {
      sources.delete(id); void source.destroy?.();
      for (const key of ocrResults.keys()) { try { if (JSON.parse(key)[0] === id) ocrResults.delete(key); } catch { /* ignore malformed cache keys */ } }
    }
  }, [doc, canUndo, canRedo, importVersion]);

  const hasPages = doc.pages.length > 0;

  // guias automáticos na primeira utilização de cada modo
  useEffect(() => {
    if (!hasPages || view === 'home' || tour || dialog || importReports.length) return;
    const id: TourId = mode;
    if (tourSeen(id)) return;
    const h = setTimeout(() => setTour(id), 600);
    return () => clearTimeout(h);
  }, [hasPages, mode, view, tour, dialog, importReports]);
  const closeTour = useCallback((all?: boolean) => {
    if (all) markAllToursSeen(); else if (tour) markTourSeen(tour);
    setTour(null);
  }, [tour]);

  const addFiles = useCallback(async (files: File[], index?: number, label?: string, replace = false) => {
    const refs: PageRef[] = [];
    const abort = new AbortController(); importAbort.current = abort;
    const added: string[] = [];
    const reports: { name: string; text: string; error?: boolean }[] = [];
    setLoading(label ?? (files.length === 1 ? t.loading.one(files[0].name) : t.loading.many(files.length)));
    try {
      for (const f of files) {
        if (abort.signal.aborted) break;
        try {
          let scan: Uint8Array | null | undefined = null;
          if (isImageFile(f) && !isHeifFile(f) && !label) {
            setLoading(null);
            scan = await new Promise((resolve) => setScanRequest({ file: f, resolve }));
            if (scan === undefined) continue;
            setLoading(t.loading.one(f.name));
          }
          const s = scan ? await loadSource(scan, f.name) : await loadSourceFromFile(f, (name, incorrect) => new Promise((resolve) => setPasswordRequest({ name, incorrect, resolve })), { signal: abort.signal, choose: () => new Promise(resolve => { setLoading(null); setHeifRequest({ resolve }); }), notice: firstFrame => reports.push({ name: f.name, text: firstFrame ? t.heif.sequenceFrame : t.heif.sequence }) });
          if (scan) s.originalFingerprint = await inputFingerprint(new Uint8Array(await f.arrayBuffer()));
          if (abort.signal.aborted) { void s.destroy?.(); break; }
          sources.set(s.id, s); added.push(s.id);
          refs.push(...s.pages.map((_, i) => ({ id: uid(), src: s.id, index: i, rot: 0 })));
        } catch (e) {
          if (!abort.signal.aborted && !(e instanceof DOMException && e.name === 'AbortError')) reports.push({ name: f.name, text: errorText(e, t), error: true });
        }
      }
    } finally {
      if (importAbort.current === abort) importAbort.current = null;
      setLoading(null);
      if (reports.length) setImportReports(reports);
    }
    if (abort.signal.aborted) { for (const id of added) { void sources.get(id)?.destroy?.(); sources.delete(id); } return; }
    if (refs.length) { if (replace) setWorkspaceVersion(v => v + 1); const target = intent.current; setLaunchAction(target); const launch = toolLaunch(target); commit((d) => insertPages(replace ? emptyDoc : d, refs, index)); setSaved(null); setView(launch.mode); setMode(launch.mode); if (launch.dialog) setDialog(launch.dialog); intent.current = embed.embedded ? (embed.tool ?? 'organize') : 'organize'; }
  }, [sources, commit, toast, t]);

  useEffect(() => {
    if (!ready || !launches.length || launchBusy.current) return;
    launchBusy.current = true;
    let supported: File[] = [];
    void enqueueImport(() => runLaunch(async () => {
      const files = await Promise.all(launches[0].files.map(handle => handle.getFile()));
      supported = files.filter(f => isPdfFile(f) || isImageFile(f));
      if (!supported.length) throw new AppError(t => t.pwa.openError);
      return chooseStart();
    }, replace => addFiles(supported, undefined, undefined, replace), () => {
      launchBusy.current = false;
      setLaunches(queue => queue.slice(1));
    })).catch(e => toast(errorText(e instanceof AppError ? e : new AppError(t => t.pwa.openError), t)));
  }, [ready, launches, addFiles, t, toast]);

  const openDemo = () => enqueueImport(async () => {
    const decision = await chooseStart();
    if (decision === 'cancel') return;
    setLoading(t.loading.demo);
    const files = await makeDemoFiles(t);
    setMode('organize');
    await addFiles(files, undefined, t.loading.demo, decision === 'new');
  });

  const queueFiles = (files: File[], index?: number, ask = false) => enqueueImport(async () => {
    const decision = ask ? await chooseStart() : 'add';
    if (decision !== 'cancel') await addFiles(files, index, undefined, decision === 'new');
  });

  const pickFiles = (index?: number) => { insertAt.current = index; fileRef.current!.click(); };

  const addSigImage = (src: HTMLImageElement | HTMLCanvasElement, sample = false) => {
    try {
      const sig = signatureFrom(src);
      setSigs((l) => [...l, sig]);
      setActiveSigId(sig.id);
      toast(t.sign.sigSaved);
      if (!sample && !saving && !saveSigs && sigs.length === 0) setPrompt('signature');
    } catch (e) {
      toast(errorText(e, t));
    }
  };
  const addSigFile = async (f: File) => {
    const url = URL.createObjectURL(f);
    try { addSigImage(await loadImage(url)); } catch (e) { toast(errorText(e, t)); } finally { URL.revokeObjectURL(url); }
  };
  const deleteSig = (id: string) => {
    const deleted = sigs.find(s => s.id === id);
    if (deleted) archivedSigs.current = [...archivedSigs.current, deleted];
    const rest = sigs.filter((s) => s.id !== id);
    setSigs(rest);
    commit((d) => removePlacements(d, (p) => isSignature(p) && p.sigId === id));
    if (activeSigId === id) setActiveSigId(rest[0]?.id ?? null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      // nos campos do formulário do PDF, Ctrl+Z / Ctrl+Y usam o histórico do documento (a escrita é guardada nele)
      const inForm = !!target.closest('.form-layer');
      if (tour || (!inForm && target.closest('input, select, textarea, dialog'))) return;
      if (e.key === '?' && !inForm) { setDialog('shortcuts'); return; }
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); redo(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, tour]);

  const launchTool = (action: ToolAction) => {
    if (action === 'heic') { intent.current = 'organize'; pickFiles(); return; }
    if (action === 'batch') { setDialog('batch'); return; }
    if (action === 'merge') { setDialog('merge'); return; }
    if (action === 'idcopy') { openIdCopy(); return; }
    if (action === 'receipts') { setReceiptsOpen(true); return; }
    if (action === 'compare') { setDialog('compare'); return; }
    if (!hasPages) { intent.current = action; pickFiles(); return; }
    setLaunchAction(action);
    const launch = toolLaunch(action);
    setMode(launch.mode); setView(launch.mode);
    if (launch.dialog) setDialog(launch.dialog);
  };

  const first = doc.pages.find((p) => p.src !== null);
  // com ocultações o nome do ficheiro original (pode ter um NIF, etc.) não é reutilizado
  const docBase = hasRedaction(doc) ? t.export.neutralName : first?.src ? baseName(sources.get(first.src)!.name) : 'document';

  return (
    <AppShell
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
      onDrop={(e) => {
        e.preventDefault();
        if (dialog === 'idCopy' || dialog === 'compare' || dialog === 'merge') return;
        const files = [...e.dataTransfer.files].filter((f) => isPdfFile(f) || isImageFile(f));
        if (files.length) void queueFiles(files, undefined, view === 'home'); else if (e.dataTransfer.files.length) toast(t.toast.onlyPdfImages);
      }}>
      <Header className={hasPages && view !== 'home' ? 'workspace-header' : 'home-header'}>
        <Button className="mobile-workspace-back" aria-label={t.storage.home} onClick={() => setView('home')}><ArrowLeft size={18} /></Button>
        <span className="mobile-filename" title={docBase}>{docBase}</span>
        {!embed.embedded && <Button className="brand" aria-label={`${t.appName}: ${t.storage.home}`} onClick={() => setView('home')}><span className="logo" aria-hidden><SignatureIcon size={17} /></span><StableText pt={pt.appName} en={en.appName} lang={lang} /></Button>}
        {!embed.embedded && <SegmentedControl variant="navigation">
          <Button className={view === 'organize' ? 'on' : ''} onClick={() => { setMode('organize'); setView('organize'); }}><LayoutGrid size={16} /> <StableText pt={pt.header.organize} en={en.header.organize} lang={lang} /></Button>
          <Button data-tour="sign-tab" className={view === 'sign' ? 'on' : ''} onClick={() => { setFocusPageId(null); setMode('sign'); setView('sign'); }} disabled={!hasPages}>
            <PenLine size={16} /> <StableText pt={pt.header.sign} en={en.header.sign} lang={lang} />
          </Button>
        </SegmentedControl>}
        <span className="grow" />
        {!embed.embedded && <Button className="header-extra" onClick={() => setDialog('compare')}><StableText pt={pt.compare.title} en={en.compare.title} lang={lang} /></Button>}
        <span className="header-extra"><PrivacyBadge onSettings={() => setDialog('settings')} /></span>
        {hasPages && <span className="group" data-tour="undo">
          <Button onClick={undo} disabled={!canUndo} title={`${t.header.undo} (${t.shortcuts.groups[0].items[0][0]})`} aria-label={t.header.undo}><Undo2 size={16} /></Button>
          <Button onClick={redo} disabled={!canRedo} title={`${t.header.redo} (${t.shortcuts.groups[0].items[1][0]})`} aria-label={t.header.redo}><Redo2 size={16} /></Button>
        </span>}
        <SegmentedControl className="header-extra" aria-label={t.header.language} title={t.header.language}>
          <span className="seg-icon" aria-hidden><Languages size={15} /></span>
          {(['pt', 'en'] as Lang[]).map((l) => (
            <Button key={l} lang={l} className={lang === l ? 'on' : ''} aria-pressed={lang === l} onClick={() => setLang(l)}>
              <span className="long">{l === 'pt' ? 'Português' : 'English'}</span><span className="short">{l.toUpperCase()}</span>
            </Button>
          ))}
        </SegmentedControl>
        <SegmentedControl className="header-extra" aria-label={t.header.theme} title={t.header.theme}>
          {([['system', Monitor, t.header.themeSystem], ['light', Sun, t.header.themeLight], ['dark', Moon, t.header.themeDark]] as const).map(([id, Icon, label]) => (
            <Button key={id} className={'icon' + (theme === id ? ' on' : '')} aria-pressed={theme === id} title={label} aria-label={label}
              onClick={() => setTheme(id as Theme)}><Icon size={15} /></Button>
          ))}
        </SegmentedControl>
        {!embed.embedded && <span className="header-extra"><HelpMenu onInstall={installPrompt ? () => { void installPrompt.prompt(); setInstallPrompt(null); } : undefined} hasPages={hasPages} onTour={(id) => { setMode(id); setView(id); setTour(id); }} onShortcuts={() => setDialog('shortcuts')} onDemo={openDemo} onSettings={() => setDialog('settings')} /></span>}
        {!embed.embedded && <details className="header-compact"><summary aria-label={t.storage.settings} title={t.storage.settings}><Settings size={18} /></summary><div className="header-compact-menu"><Button onClick={() => setDialog('settings')}>{t.storage.settings}</Button><Button onClick={() => setDialog('compare')}>{t.compare.title}</Button><HelpMenu onInstall={installPrompt ? () => { void installPrompt.prompt(); setInstallPrompt(null); } : undefined} hasPages={hasPages} onTour={(id) => { setMode(id); setView(id); setTour(id); }} onShortcuts={() => setDialog('shortcuts')} onDemo={openDemo} onSettings={() => setDialog('settings')} /></div></details>}
        {hasPages && <Button data-tour="export" className="primary" disabled={!hasPages} onClick={() => setDialog('export')}><Download size={16} /> <span className="hide-sm"><StableText pt={pt.header.export} en={en.header.export} lang={lang} /></span></Button>}
      </Header>
      {hasPages && view !== 'home' && <nav className="mobile-workspace-nav" aria-label={t.mobile.tools}>
        <Button onClick={() => { setMode('organize'); setView('organize'); }} aria-pressed={mode === 'organize'}><LayoutGrid size={18} />{t.header.organize}</Button>
        <Button onClick={() => { setEditorRequest({ tool: 'text' }); setMode('sign'); setView('sign'); }}><Pencil size={18} />{t.mobile.edit}</Button>
        <Button onClick={() => { setEditorRequest({ tool: 'signature' }); setMode('sign'); setView('sign'); }}><PenLine size={18} />{t.header.sign}</Button>
        <details className="mobile-more"><summary><MoreHorizontal size={18} />{t.mobile.more}</summary><div className="mobile-more-menu">
          <Button onClick={undo} disabled={!canUndo}><Undo2 size={16} />{t.header.undo}</Button><Button onClick={redo} disabled={!canRedo}><Redo2 size={16} />{t.header.redo}</Button>
          <Button onClick={() => setDialog('settings')}>{t.storage.settings}</Button><Button onClick={() => setDialog('compare')}>{t.compare.title}</Button>
          <HelpMenu onInstall={installPrompt ? () => { void installPrompt.prompt(); setInstallPrompt(null); } : undefined} hasPages={hasPages} onTour={(id) => { setMode(id); setView(id); setTour(id); }} onShortcuts={() => setDialog('shortcuts')} onDemo={openDemo} onSettings={() => setDialog('settings')} />
        </div></details>
      </nav>}
      <Input ref={fileRef} type="file" accept="application/pdf,.pdf,image/*,.heic,.heif,image/heic,image/heif" multiple hidden
        onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void queueFiles(files, insertAt.current, view === 'home'); }} />

      {view === 'home' || !hasPages ? (
        <div className="empty">
          {(!embed.embedded || !embed.tool) && hasPages && <section className="resume-card"><div className="resume-thumb">{!redactedPageIds(doc, [doc.pages[0]]).has(doc.pages[0].id) && <Thumb page={doc.pages[0]} sources={sources} />}</div><div><h3>{t.storage.current}</h3><p>{[...new Set(doc.pages.flatMap(p => p.src ? [sources.get(p.src)?.name ?? ''] : []))].join(', ')} · {t.organize.pages(doc.pages.length)}</p><Button className="primary" onClick={() => setView(mode)}>{t.storage.resume}</Button> <Button onClick={() => setConfirmClose(true)}>{t.storage.closeDoc}</Button></div></section>}
          {(!embed.embedded || !embed.tool) && saved && !hasPages && <section className="resume-card"><div><h3>{t.storage.saved}</h3><p>{saved.sources.map(s => s.name).join(', ')} · {t.organize.pages(saved.doc.pages.length)} · {new Date(saved.date).toLocaleString(lang)}</p><Button className="primary" onClick={restore}>{t.storage.resume}</Button> <Button onClick={deleteSession}>{t.storage.discard}</Button></div></section>}
          {embed.tool && ['idcopy', 'receipts', 'compare', 'merge', 'batch'].includes(embed.tool) ? <Button className="feature id-feature" onClick={() => launchTool(embed.tool!)}><span className="feature-icon"><FileUp size={18} /></span><span><strong>{searchTools('', lang).find(item => item.action === embed.tool)?.name}</strong></span></Button> : <div className="empty-card" onClick={() => pickFiles()}>
            <div className="empty-icon"><FileUp size={36} strokeWidth={1.6} /></div>
            <h2>{embed.tool ? searchTools('', lang).find(item => item.action === embed.tool)?.name : t.empty.title}</h2>
            <div className="empty-actions" onClick={(e) => e.stopPropagation()}>
              <Button className="primary big" onClick={() => pickFiles()}>{t.empty.choose}</Button>
              {!embed.embedded && <label className="camera-label mobile-only">{t.organize.camera}<Input type="file" accept="image/*,.heic,.heif,image/heic,image/heif" capture="environment" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void queueFiles([f], undefined, true); }} /></label>}
              {!embed.embedded && <Button className="big" onClick={openDemo}><Sparkles size={16} /> {t.empty.demo}</Button>}
            </div>
          </div>}
          {recoveryNotice && <section className="recovery-notice"><p>{t.backup.notice}</p><Button onClick={() => { dismissRecovery(); setDialog('settings'); backupInput.current?.click(); }}>{t.backup.restore}</Button> <Button onClick={dismissRecovery}>{t.backup.dismiss}</Button></section>}
          {!embed.tool && <><Button className="feature id-feature" onClick={openIdCopy}><span className="feature-icon"><FileUp size={18} /></span><span><strong>{t.idCopy.title}</strong><p>{t.idCopy.privacy}</p></span></Button>
          <Button className="feature id-feature" onClick={() => setReceiptsOpen(true)}><span className="feature-icon"><FileDown size={18} /></span><span><strong>{t.receipts.title}</strong><p>{t.receipts.description}</p></span></Button>
          <PrivacyPanel />
          <section className="tool-catalog" aria-labelledby="catalog-title">
            <h2 id="catalog-title">{t.catalog.title}</h2>
            <ToolSearch label={t.catalog.search} value={toolQuery} onChange={setToolQuery} />
            <div className="catalog-grid">
              {searchTools(toolQuery, lang).map(item => <ToolCard key={item.action} category={t.catalog.categories[item.category]} name={item.name} detail={item.detail} onClick={() => launchTool(item.action)} />)}
            </div>
            {!searchTools(toolQuery, lang).length && <p role="status">{t.catalog.none}</p>}
          </section></>}
        </div>
      ) : (
        <>
        <Organizer toolbarOnly={mode === 'sign'} onPrivacy={() => setDialog('settings')} onEditText={() => { setEditorRequest({ tool: 'text' }); setMode('sign'); setView('sign'); }} onProtect={() => setDialog('export')} onRedact={() => { setEditorRequest({ tool: 'redact' }); setMode('sign'); setView('sign'); }} initialAction={mode === 'organize' ? launchAction : undefined} embeddedTool={embed.embedded ? embed.tool : null} initialOcrOpen={mode === 'organize' && embed.tool === 'ocr'} doc={doc} sources={sources} sigs={allSigs} commit={commit} undo={undo} redo={redo} canUndo={canUndo} canRedo={canRedo} selection={selection} setSelection={setSelection}
          onBatch={() => setDialog('batch')} onIdCopy={() => { setActiveTool('idcopy'); replaceIdCopy.current = false; setDialog('idCopy'); }} onAddFiles={(files, index) => { void queueFiles(files, index); }} onPickFiles={pickFiles} onSplit={() => { setActiveTool('split'); setDialog('split'); }} onCompress={() => { setActiveTool('compress'); setDialog('compress'); }} onDecorations={() => setDialog('decorations')} onImages={() => { setActiveTool('images'); setDialog('images'); }} onOcr={() => setActiveTool('ocr')} onProperties={() => setDialog('properties')} onOutline={() => setDialog('outline')} onVerify={() => setDialog('verify')} toast={toast}
          onOpenPage={(id) => { setEditorRequest({ tool: 'signature' }); setActiveTool('sign'); setFocusPageId(id); setMode('sign'); setView('sign'); }} />
        {mode === 'sign' && <Editor toolRequest={editorRequest} embeddedTool={embed.embedded ? embed.tool : null} initialTool={toolLaunch(launchAction).editorTool} doc={doc} sources={sources} commit={commit} undo={undo} sigs={sigs} renderSigs={allSigs} activeSigId={activeSigId} setActiveSigId={setActiveSigId}
          onAddSigImage={addSigImage} onAddSigFile={addSigFile} onDeleteSig={deleteSig}
          onSampleSig={() => addSigImage(sampleSignatureCanvas(t.demo.sampleName), true)}
          ink={ink} setInk={setInk} city={settings.city} setCity={city => setSettings(s => ({ ...s, city }))} dateFmt={settings.dateFmt} setDateFmt={dateFmt => setSettings(s => ({ ...s, dateFmt }))} focusPageId={focusPageId} setPageSelection={setSelection} toast={toast} exported={exported} />}
        </>
      )}

      {
        <ExportDialog key={workspaceVersion} open={dialog === 'export' || dialog === 'compress'} initialCompress={dialog === 'compress'} doc={doc} sources={sources} sigs={allSigs} selection={selection}
          defaultName={hasRedaction(doc) ? `${docBase}.pdf` : `${docBase}_${doc.placements.length ? (lang === 'pt' ? 'assinado' : 'signed') : (lang === 'pt' ? 'editado' : 'edited')}.pdf`}
          onClose={() => setDialog(null)} onExported={() => setExported(true)} onImages={canOpenTool(embed.embedded ? embed.tool : null, 'images') ? () => { setActiveTool('images'); setDialog('images'); } : undefined} toast={toast} />
      }
      {dialog === 'compare' && <CompareDialog sources={sources} doc={doc} onClose={() => setDialog(null)} />}
      {hasPages && (
        <SplitDialog key={exportDocumentKey(doc.pages)} open={dialog === 'split'} doc={doc} sources={sources} sigs={allSigs} selection={selection} baseName={docBase}
          onClose={() => setDialog(null)} toast={toast} />
      )}
      {dialog === 'images' && (
        <ImagesDialog doc={doc} sources={sources} sigs={allSigs} selection={selection} baseName={docBase} onClose={() => setDialog(null)} toast={toast} />
      )}
      {dialog === 'batch' && <BatchDialog custom={batchRecipes} setCustom={setBatchRecipes} doc={doc} sources={sources} onClose={() => setDialog(null)} />}
      {dialog === 'merge' && <MergeDialog doc={doc} workspaceSources={sources} onClose={() => setDialog(null)} onEdit={async (bytes, signal) => { const source = await loadSource(bytes, 'combined.pdf'); if (signal.aborted) { await source.destroy?.(); return; } sources.set(source.id, source); commit(d => insertPages(d, source.pages.map((_, index) => ({ id: uid(), src: source.id, index, rot: 0 })))); setView('organize'); setMode('organize'); setDialog(null); }} />}
      {dialog === 'idCopy' && <IdCopyDialog onClose={() => setDialog(null)} onCreate={async (bytes, signal) => { const source = await loadSource(bytes, 'id-copy.pdf'); if (signal.aborted) { await source.destroy?.(); return; } sources.set(source.id, source); commit((d) => insertPages(replaceIdCopy.current ? emptyDoc : d, [{ id: uid(), src: source.id, index: 0, rot: 0 }])); if (replaceIdCopy.current) setWorkspaceVersion(v => v + 1); replaceIdCopy.current = false; setMode('organize'); setView('organize'); setDialog(null); }} />}
      {dialog === 'outline' && <OutlineDialog doc={doc} sources={sources} commit={commit} onClose={() => setDialog(null)} />}
      {dialog === 'verify' && <SignatureVerifyDialog sources={sources} onClose={() => setDialog(null)} />}
      {dialog === 'properties' && <PropertiesDialog doc={doc} sources={sources} commit={commit} onClose={() => setDialog(null)} />}
      {dialog === 'decorations' && <DecorationsDialog doc={doc} commit={commit} onClose={() => setDialog(null)} />}
      {dialog === 'settings' && <Modal title={t.storage.settings} onClose={() => setDialog(null)} footer={<Button onClick={() => setDialog(null)}>{t.common.close}</Button>}>
        <div className="settings-preferences"><SegmentedControl variant="plain" aria-label={t.header.language}>{(['pt', 'en'] as Lang[]).map(l => <Button key={l} lang={l} aria-pressed={lang === l} onClick={() => setLang(l)}>{l.toUpperCase()}</Button>)}</SegmentedControl><SegmentedControl variant="plain" aria-label={t.header.theme}>{([['system', Monitor, t.header.themeSystem], ['light', Sun, t.header.themeLight], ['dark', Moon, t.header.themeDark]] as const).map(([id, Icon, label]) => <Button key={id} aria-label={label} title={label} aria-pressed={theme === id} onClick={() => setTheme(id)}><Icon size={16} /></Button>)}</SegmentedControl></div>
        <TranslationPacks />
        <section aria-label={t.licenses.title}><h3>{t.licenses.title}</h3><p>{t.licenses.libheif}</p><a href="/libheif/LICENSE.txt" target="_blank" rel="noreferrer">{t.licenses.text}</a></section>
        <p>{t.storage.explanation}</p><ChoiceRow type="checkbox" checked={saving} onChange={e => setSavingPolicy(e.target.checked)}>{t.storage.save}</ChoiceRow>
        <p><Button onClick={() => void downloadBackup()}>{t.backup.download}</Button> <Button onClick={() => backupInput.current?.click()}>{t.backup.restore}</Button></p>
        {backupPreview && <section><h3>{t.backup.preview}</h3><p>{t.storage.signatures}: {backupPreview.signatures.length}</p><p>{t.backup.workspace}: {backupPreview.session?.doc.pages.length ? `${t.backup.present} (${t.organize.pages(backupPreview.session.doc.pages.length)})` : t.backup.absent}</p><p>{t.backup.prefs}: {([['lang', t.backup.prefLang], ['theme', t.backup.prefTheme], ['tours', t.backup.prefTours], ['city', t.backup.prefCity], ['dateFormat', t.backup.prefDate], ['ink', t.backup.prefInk]] as const).filter(([key]) => backupPreview.preferences[key] !== undefined).map(([, label]) => label).join(', ') || t.storage.none}</p><ChoiceRow type="radio" name="backup-mode" checked={backupMode === 'merge'} onChange={() => setBackupMode('merge')}>{t.backup.merge}</ChoiceRow><ChoiceRow type="radio" name="backup-mode" checked={backupMode === 'replace'} onChange={() => setBackupMode('replace')}>{t.backup.replace}</ChoiceRow><p>{backupMode === 'merge' ? t.backup.mergeHelp : t.backup.replaceHelp}</p>{!saving && <ChoiceRow type="checkbox" checked={saving} onChange={e => setSavingPolicy(e.target.checked)}>{t.backup.enable}</ChoiceRow>}<Button className="primary" disabled={!saving} onClick={() => void importBackup()}>{t.backup.apply}</Button> <Button onClick={() => setBackupPreview(null)}>{t.common.cancel}</Button></section>}
        <p>{t.storage.signatures}: {sigs.length} <Button onClick={() => { archivedSigs.current = [...archivedSigs.current, ...sigs]; setSigs([]); setActiveSigId(null); try { localStorage.removeItem(LEGACY_SIGS); } catch { storageError(); } setSaved(v => v ? { ...v, sigs: [], doc: removePlacements(v.doc, isSignature) } : null); commit(d => removePlacements(d, isSignature)); }}>{t.storage.delete}</Button></p>
        <p>{t.storage.sessions}: {saved ? `${t.organize.pages(saved.doc.pages.length)} · ${t.storage.size(Math.ceil(saved.sources.reduce((n, s) => n + s.bytes.byteLength, 0) / 1024))}` : saving && hasPages && !blockedDoc.current ? `${t.organize.pages(doc.pages.length)} · ${t.storage.size(Math.ceil(serializeSession(doc, sources, sigs, ink).sources.reduce((n, s) => n + s.bytes.byteLength, 0) / 1024))}` : t.storage.none} <Button onClick={deleteSession}>{t.storage.delete}</Button></p>
        <p>{t.storage.preferences} <Button onClick={() => { try { ['pdf-toolbox.lang', 'pdf-toolbox.theme', 'pdf-toolbox.tours.v1'].forEach(k => localStorage.removeItem(k)); } catch { storageError(); } }}>{t.storage.delete}</Button></p><ChoiceRow type="checkbox" checked={keepPrefs} onChange={e => setKeepPrefs(e.target.checked)}>{t.storage.keepPrefs}</ChoiceRow>
        {!confirmClear ? <Button className="danger" onClick={() => setConfirmClear(true)}>{t.storage.clearAll}</Button> : <><p>{t.storage.confirmClear}</p><Button className="danger" onClick={() => { try { restoreConsent.invalidate(); clearKeys(localStorage, keepPrefs); savingRef.current = false; setSaving(false); setBatchRecipes([]); setSaveSigs(false); setSaved(null); archivedSigs.current = []; setSigs([]); setActiveSigId(null); setInk(DEFAULT_INK); setSettings(DEFAULT_SESSION_SETTINGS); reset(emptyDoc); setWorkspaceVersion(v => v + 1); for (const source of sources.values()) void source.destroy?.(); sources.clear(); clearSignatureCache(); ocrResults.clear(); releaseThumbs(); setView('home'); setConfirmClear(false); void store.clear().catch(storageError); void Promise.all([deletePack('pten'), deletePack('enpt')]).catch(storageError); } catch { storageError(); } }}>{t.storage.delete}</Button> <Button onClick={() => setConfirmClear(false)}>{t.common.cancel}</Button></>}
      </Modal>}
      {confirmClose && <Modal title={t.storage.closeDoc} onClose={() => setConfirmClose(false)} footer={<><Button onClick={() => setConfirmClose(false)}>{t.common.cancel}</Button><Button onClick={() => { commit(() => emptyDoc); setWorkspaceVersion(v => v + 1); releaseThumbs(); setConfirmClose(false); toast(t.storage.closed, { label: t.header.undo, run: undo }); }}>{t.storage.closeDoc}</Button></>}><p>{t.storage.closeConfirm}</p></Modal>}
      {prompt && <Modal title={t.storage.save} onClose={() => setPrompt(null)}><p>{prompt === 'legacy' ? t.storage.legacy : t.storage.signaturePrompt}</p><Button onClick={() => { try { localStorage.setItem('pdf-toolbox.signature-consent', 'true'); setSaveSigs(true); setPrompt(null); } catch { storageError(); } }}>{t.storage.yes}</Button> <Button onClick={() => { if (prompt === 'legacy') { try { localStorage.removeItem(LEGACY_SIGS); setSigs([]); } catch { storageError(); return; } } setPrompt(null); }}>{t.storage.no}</Button></Modal>}
      {choice && <Modal title={t.storage.addOrNew} onClose={() => { choice('cancel'); setChoice(null); }}><Button onClick={() => { choice('add'); setChoice(null); }}>{t.storage.add}</Button> <Button onClick={() => { choice('new'); setChoice(null); }}>{t.storage.new}</Button></Modal>}
      {dialog === 'shortcuts' && <ShortcutsDialog onClose={() => setDialog(null)} />}
      {tour && <Tour key={tour} steps={t.tours[tour]} onClose={closeTour} />}

      {receiptsOpen && <Suspense fallback={null}><ReceiptsDialog doc={doc} sources={sources} onClose={() => setReceiptsOpen(false)} /></Suspense>}
      {(importReports.length > 1 || (importReports.length === 1 && importReports[0].error)) && <Modal title={t.heif.importResults} onClose={() => setImportReports([])} footer={<Button onClick={() => setImportReports([])}>{t.common.close}</Button>}><ul>{importReports.map((report, i) => <li key={i}><strong>{report.name}</strong>: {report.text}</li>)}</ul></Modal>}
      {heifRequest && <Modal title={t.heif.collectionTitle} onClose={() => { heifRequest.resolve(null); setHeifRequest(null); }} footer={<><Button onClick={() => { heifRequest.resolve(false); setHeifRequest(null); setLoading(t.heif.processing); }}>{t.heif.primary}</Button><Button onClick={() => { heifRequest.resolve(true); setHeifRequest(null); setLoading(t.heif.processing); }}>{t.heif.all}</Button></>}><p>{t.heif.collectionDescription}</p></Modal>}
      {scanRequest && <PhotoScanDialog key={scanRequest.file.name} file={scanRequest.file} onResult={(value) => { scanRequest.resolve(value); setScanRequest(null); }} />}
      {passwordRequest && <PasswordDialog key={`${passwordRequest.name}:${passwordRequest.incorrect}`} name={passwordRequest.name} incorrect={passwordRequest.incorrect} onSubmit={(password) => { passwordRequest.resolve(password); setPasswordRequest(null); }} />}
      {loading && !scanRequest && !passwordRequest && <WorkflowShell title={loading} state="processing" onClose={() => { if (window.confirm(t.workflow.confirmCancel)) importAbort.current?.abort(); }} footer={<Button onClick={() => importAbort.current?.abort()}>{t.common.cancel}</Button>}><p role="status">{loading}</p></WorkflowShell>}
      {updateWorker && <div className="toast pwa-update" role="status"><span>{t.pwa.update}</span><Button onClick={() => setConfirmUpdate(true)}>{t.pwa.reload}</Button></div>}
      {confirmUpdate && updateWorker && <Modal title={t.pwa.reload} onClose={() => setConfirmUpdate(false)} footer={<>
        <Button onClick={() => setConfirmUpdate(false)}>{t.common.cancel}</Button>
        {hasPages && <Button onClick={() => { setConfirmUpdate(false); setDialog('export'); }}>{t.common.export}</Button>}
        <Button onClick={async () => {
          try {
            if (savingRef.current && browserSavingEnabled()) await store.write(snapshotWithArchived(sessionSnapshot(doc, savedRef.current, !!blockedDoc.current, sources, sigs, ink, settings), archivedSigs.current));
            if (saveSigs && localStorage.getItem('pdf-toolbox.signature-consent') === 'true' && !saveSignatures(sigs)) throw new Error();
            navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
            updateWorker.postMessage('SKIP_WAITING');
          } catch { storageError(); }
        }}>{saving ? t.pwa.saveReload : t.pwa.discardReload}</Button>
      </>}><p>{saving ? t.pwa.saveUpdate : t.pwa.unsavedUpdate}</p></Modal>}
      {toastMsg && (
        <div key={toastMsg.id} ref={el => { if (el && !el.matches(':popover-open')) el.showPopover(); }} popover="manual" className="toast" role="status">
          <span>{toastMsg.text}</span>
          {toastMsg.action && <Button onClick={() => { toastMsg.action!.run(); setToastMsg(null); }}>{toastMsg.action.label}</Button>}
        </div>
      )}
        <Input ref={backupInput} type="file" accept="application/json,.json" hidden onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; if (file.size > BACKUP_LIMIT) { toast(errorText(new AppError(t => t.backup.invalid), t)); return; } setBackupPreview(null); void file.text().then(async text => { const backup = parseBackup(text); await validateBackupSources(backup, async (bytes, name) => { const source = await loadSource(bytes, name, (sourceName, incorrect) => new Promise(resolve => setPasswordRequest({ name: sourceName, incorrect, resolve }))); try { return source.pages.length; } finally { await source.destroy?.(); } }); setBackupPreview(backup); }).catch(error => toast(errorText(error instanceof AppError ? error : new AppError(t => t.backup.invalid), t))); }} />
    </AppShell>
  );
}
