"use client";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import {
  Map,
  Store,
  ClipboardList,
  PanelsTopLeft,
  Menu,
  X,
  Search,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ArrowRight,
} from "lucide-react";
export function Navigation() {
  const path = usePathname(),
    [open, set] = useState(false);
  return (
    <header
      className="top"
      onKeyDown={(e) => {
        if (e.key === "Escape") set(false);
      }}
    >
      <Link href="/" className="word" onClick={() => set(false)}>
        <Image src="/icon.svg" width={32} height={36} alt="" />
        Jagah Hai?
      </Link>
      <button
        className="hamb"
        aria-expanded={open}
        aria-label="Navigation"
        onClick={() => set(!open)}
      >
        {open ? <X /> : <Menu />}
      </button>
      <nav data-open={open} aria-label="Main">
        {(
          [
            ["/", "Explore Map", Map],
            ["/allocations", "Find a Spot", Store],
            ["/survey", "Survey", ClipboardList],
            ["/review", "Staff Portal", PanelsTopLeft],
          ] as const
        ).map(([url, name, Icon]) => (
          <Link
            key={url}
            aria-current={url === path ? "page" : undefined}
            href={url}
            onClick={() => set(false)}
          >
            <Icon />
            {name}
          </Link>
        ))}
      </nav>
      <Link
        className="cta"
        href={path === "/allocations" ? "/demo-allocation" : "/allocations"}
        onClick={() => set(false)}
      >
        {path === "/allocations" ? "Try the demo" : "Find a vending spot"}
        <ArrowRight />
      </Link>
    </header>
  );
}
export function SearchBox({
  value,
  set,
  placeholder,
}: {
  value: string;
  set: (s: string) => void;
  placeholder: string;
}) {
  return (
    <div className="finder">
      <Search />
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
      {value && (
        <button type="button" aria-label="Clear search" onClick={() => set("")}>
          <X />
        </button>
      )}
    </div>
  );
}
export function Notice({
  children,
  error = false,
}: {
  children: ReactNode;
  error?: boolean;
}) {
  return (
    <div className="notice" role={error ? "alert" : "status"}>
      {children}
    </div>
  );
}
export function Loading() {
  return (
    <div role="status" className="skeleton">
      Loading…
    </div>
  );
}
export function Confirm({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="confirmed">
      <CheckCircle2 />
      <h2>{title}</h2>
      {children}
    </section>
  );
}
export function Sheet({
  level,
  set,
  children,
  label,
}: {
  level: number;
  set: (n: number) => void;
  children: ReactNode;
  label: string;
}) {
  const start = useRef(0),
    drag = useRef(false);
  return (
    <aside className="sheet" data-level={level} aria-label="Location details">
      <button
        className="handle"
        aria-expanded={level > 0}
        onPointerDown={(e) => {
          start.current = e.clientY;
          drag.current = false;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            const dy = e.clientY - start.current;
            drag.current = Math.abs(dy) > 8;
            e.currentTarget.parentElement!.style.setProperty("--dy", dy + "px");
          }
        }}
        onPointerCancel={(e) =>
          e.currentTarget.parentElement!.style.removeProperty("--dy")
        }
        onPointerUp={(e) => {
          e.currentTarget.parentElement!.style.removeProperty("--dy");
          const d = start.current - e.clientY;
          if (Math.abs(d) > 24)
            set(Math.max(0, Math.min(2, level + Math.sign(d))));
        }}
        onClick={(e) => {
          if (!drag.current || !e.detail)
            set(level === 0 ? 1 : level === 1 && innerWidth <= 760 ? 2 : 0);
        }}
      >
        <i />
        {level ? (
          <>
            <span className="deskLabel">Location details</span>
            <span className="mobLabel">
              {level === 1 ? "Expand evidence" : "Collapse evidence"}
            </span>
          </>
        ) : (
          label
        )}
        {level ? (
          <ChevronDown className={level === 1 ? "turn" : ""} />
        ) : (
          <ChevronUp />
        )}
      </button>
      {level > 0 && (
        <div className="sheetBody" key={label}>
          {children}
        </div>
      )}
    </aside>
  );
}
