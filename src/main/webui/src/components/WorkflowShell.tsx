import { useEffect, useState, type ReactNode, type DragEventHandler } from 'react';
import { useI18n } from '../i18n';
import { workflowStatus, workflowStep, type WorkflowState } from '../lib/workflow';
import { Modal } from './Modal';

export function useWorkflowBusy(busy: boolean): 'preparing' | 'processing' {
  const [processing, setProcessing] = useState(false);
  useEffect(() => {
    if (!busy) { setProcessing(false); return; }
    const timer = setTimeout(() => setProcessing(true), 0);
    return () => clearTimeout(timer);
  }, [busy]);
  return processing ? 'processing' : 'preparing';
}

export function WorkflowShell({ title, state, selected = true, onClose, footer, children, wide, onDragOver, onDrop }: {
  title: string; state: WorkflowState; selected?: boolean; onClose: () => void; footer: ReactNode; children: ReactNode; wide?: boolean; onDragOver?: DragEventHandler<HTMLDialogElement>; onDrop?: DragEventHandler<HTMLDialogElement>;
}) {
  const { t } = useI18n();
  const step = workflowStep(state, selected);
  const status = workflowStatus(state, t.workflow);
  return <Modal title={title} onClose={onClose} footer={footer} wide={wide} onDragOver={onDragOver} onDrop={onDrop}>
    <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{status}</div>
    <ol className="workflow-steps" aria-label={t.workflow.steps}>
      {[t.workflow.select, t.workflow.configure, t.workflow.process, t.workflow.download].map((label, i) =>
        <li key={label} aria-current={i === step ? 'step' : undefined}>{label}</li>)}
    </ol>
    {(state === 'preparing' || state === 'processing') && <progress aria-label={t.workflow.process} />}
    {children}
  </Modal>;
}
