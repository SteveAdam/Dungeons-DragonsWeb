// Plain stand-ins for the P0-3 components, with the props P0-7 uses. The page tests swap them in with vi.mock so
// they test P0-7's logic whatever the real components render.
import type { ButtonHTMLAttributes, ElementType, HTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';
import { NavLink, type NavLinkProps } from 'react-router-dom';

export function Paper({
  variant,
  as: As = 'div',
  children,
  texture: _texture,
  ...rest
}: {
  variant?: 'torn' | 'flat' | 'framed';
  texture?: 'full' | 'flat' | 'painted';
  as?: ElementType;
  children?: ReactNode;
} & HTMLAttributes<HTMLElement>) {
  void _texture; // not a DOM attribute
  return (
    <As data-paper={variant ?? 'flat'} {...rest}>
      {children}
    </As>
  );
}
export function Button({
  variant = 'primary',
  ...rest
}: {
  variant?: 'primary' | 'ghost' | 'iron' | 'ribbon' | 'die' | 'danger' | 'rune';
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button data-variant={variant} {...rest} />;
}
export function Tag({ children }: { children: ReactNode }) {
  return <span data-tag>{children}</span>;
}
export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} />;
}
export function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}) {
  return (
    <label>
      <input type="checkbox" role="switch" checked={checked} onChange={e => onChange(e.target.checked)} /> {label}
    </label>
  );
}
export function DmBanner() {
  return (
    <div role="note" data-dm-banner>
      DM mode
    </div>
  );
}
export function RibbonTabs({
  tabs,
  value,
  onChange,
  ...rest
}: {
  tabs: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
} & Omit<HTMLAttributes<HTMLElement>, 'onChange'>) {
  return (
    <div role="tablist" {...rest}>
      {tabs.map(t => (
        <button key={t.id} role="tab" aria-selected={t.id === value} onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function IconLink({
  icon: _icon,
  children,
  ...rest
}: { icon: unknown; children: ReactNode } & Omit<NavLinkProps, 'children'>) {
  void _icon; // the real one draws an icon
  return <NavLink {...rest}>{children}</NavLink>;
}
export const iconClasses = { host: 'icon-host', icon: 'icon' };
export const ICON_PROPS = { size: '1em', strokeWidth: 2, 'aria-hidden': true } as const;

// The layout kit (grid, section title, band, dice): plain elements with the same roles.
export function PageGrid({
  as: As = 'main',
  children,
  ...rest
}: { as?: ElementType; children?: ReactNode } & HTMLAttributes<HTMLElement>) {
  return <As {...rest}>{children}</As>;
}
export function Cell({
  as: As = 'div',
  span: _span,
  spanMd: _spanMd,
  children,
  ...rest
}: { as?: ElementType; span?: number; spanMd?: number; children?: ReactNode } & HTMLAttributes<HTMLElement>) {
  void _span; // not DOM attributes
  void _spanMd;
  return <As {...rest}>{children}</As>;
}
export function SectionTitle({
  onDesk: _onDesk,
  children,
  ...rest
}: { onDesk?: boolean; children?: ReactNode } & HTMLAttributes<HTMLHeadingElement>) {
  void _onDesk; // not a DOM attribute
  return <h2 {...rest}>{children}</h2>;
}
export function Band({ items }: { items: ReactNode[] }) {
  const shown = items.filter(Boolean);
  return shown.length > 0 ? (
    <p>
      {shown.map((item, i) => (
        <span key={i}>{item}</span>
      ))}
    </p>
  ) : null;
}
export function Dice() {
  return null;
}
export function OrnateDivider() {
  return <hr data-ornate />;
}
export function GameIcon({ name }: { name: string }) {
  return <span data-game-icon={name} />;
}
