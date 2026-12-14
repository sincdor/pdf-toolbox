import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from 'react';

export const Checkbox = forwardRef<HTMLInputElement, Omit<ComponentPropsWithoutRef<'input'>, 'type'>>(function Checkbox(props, ref) { return <Input {...props} type="checkbox" ref={ref} />; });
export const Radio = forwardRef<HTMLInputElement, Omit<ComponentPropsWithoutRef<'input'>, 'type'>>(function Radio(props, ref) { return <Input {...props} type="radio" ref={ref} />; });
export const Textarea = forwardRef<HTMLTextAreaElement, ComponentPropsWithoutRef<'textarea'>>(function Textarea(props, ref) { return <textarea {...props} ref={ref} />; });
export function Field(props: ComponentPropsWithoutRef<'label'>) { return <label {...props} />; }
export function Toolbar(props: ComponentPropsWithoutRef<'div'>) { return <div {...props} />; }
export function Sheet(props: ComponentPropsWithoutRef<'div'>) { return <div {...props} />; }
export function ModalFooter(props: ComponentPropsWithoutRef<'div'>) { return <div {...props} className={`modal-footer ${props.className ?? ''}`} />; }

export function AppShell(props: ComponentPropsWithoutRef<'div'>) { return <div {...props} className={`app ${props.className ?? ''}`} />; }
export function Header(props: ComponentPropsWithoutRef<'header'>) { return <header {...props} className={`toolbar main ${props.className ?? ''}`} />; }
export function EditorToolbar(props: ComponentPropsWithoutRef<'div'>) { return <Toolbar {...props} className={`toolbar sub ${props.className ?? ''}`} />; }
export const Button = forwardRef<HTMLButtonElement, ComponentPropsWithoutRef<'button'>>(function Button(props, ref) { return <button type="button" {...props} ref={ref} />; });
export const Input = forwardRef<HTMLInputElement, ComponentPropsWithoutRef<'input'>>(function Input(props, ref) { return <input {...props} ref={ref} />; });
export function ToolSearch({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="tool-search">{label}<Input type="search" value={value} onChange={e => onChange(e.target.value)} /></label>;
}
export function ToolCard({ category, name, detail, onClick }: { category: string; name: string; detail: string; onClick: () => void }) {
  return <Button className="catalog-card" onClick={onClick}><span className="catalog-category">{category}</span><strong>{name}</strong><span>{detail}</span></Button>;
}
export function PropertiesPanel({ children, ...props }: ComponentPropsWithoutRef<'div'> & { children: ReactNode }) { return <div {...props}>{children}</div>; }

export const Select = forwardRef<HTMLSelectElement, ComponentPropsWithoutRef<'select'>>(function Select(props, ref) { return <select {...props} ref={ref} />; });

/** Reserve the space needed by both translations without exposing duplicate text. */
export function StableText({ pt, en, lang }: { pt: string; en: string; lang: 'pt' | 'en' }) {
  return <span className="stable-text"><span lang="pt" aria-hidden="true">{pt}</span><span lang="en" aria-hidden="true">{en}</span><span lang={lang}>{lang === 'pt' ? pt : en}</span></span>;
}

/** Shared labelled choice row; keeps the native input and label semantics. */
export function ChoiceRow({ children, ...props }: ComponentPropsWithoutRef<'input'> & { children: ReactNode }) {
  const { type, ...rest } = props;
  return <Field className="check">{type === 'checkbox' ? <Checkbox {...rest} /> : type === 'radio' ? <Radio {...rest} /> : <Input {...rest} type={type} />} {children}</Field>;
}

export function SegmentedControl({ className = '', variant = 'default', role, ...props }: ComponentPropsWithoutRef<'div'> & { variant?: 'default' | 'plain' | 'navigation' }) {
  if (variant === 'navigation') return <nav {...props} role={role} className={`tabs ${className}`} />;
  return <div {...props} role={role ?? 'group'} className={variant === 'default' ? `seg ${className}` : className || undefined} />;
}
