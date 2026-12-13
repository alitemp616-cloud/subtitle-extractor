import React, { useEffect, useId, useRef, useState } from 'react';

// A dropdown in the app's own style, following the ARIA "select-only combobox" pattern.
export default function Select({
  label,
  value,
  options,
  onChange,
  width,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  width: number;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [up, setUp] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const id = useId();
  const selected = Math.max(0, options.findIndex((o) => o.value === value));

  function show(index = selected) {
    const height = Math.min(options.length * 33 + 10, 240) + 8;
    setUp(window.innerHeight - button.current!.getBoundingClientRect().bottom < height);
    setActive(index);
    setOpen(true);
  }

  function choose(index: number) {
    setOpen(false);
    if (options[index].value !== value) onChange(options[index].value);
  }

  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  // Typing letters jumps to the matching option, as in a system dropdown.
  function jumpTo(key: string) {
    const now = Date.now();
    const text = (now - typed.current.at < 600 ? typed.current.text : '') + key.toLowerCase();
    typed.current = { text, at: now };
    const found = options.findIndex((o) => o.label.toLowerCase().startsWith(text));
    if (found >= 0) show(found);
  }

  function handleKey(e: React.KeyboardEvent) {
    const last = options.length - 1;
    if (e.key === 'Tab') {
      if (open) choose(active);
      return;
    }
    if (e.key === 'ArrowDown') open ? setActive(Math.min(active + 1, last)) : show();
    else if (e.key === 'ArrowUp') open ? setActive(Math.max(active - 1, 0)) : show();
    else if (e.key === 'Home') show(0);
    else if (e.key === 'End') show(last);
    else if (e.key === 'Enter' || e.key === ' ') open ? choose(active) : show();
    else if (e.key === 'Escape' && open) setOpen(false);
    else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) jumpTo(e.key);
    else return;
    e.preventDefault();
  }

  return (
    <div className="select" style={{ width }}>
      <button
        ref={button}
        type="button"
        className="input select-button"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        tabIndex={0}
        onClick={() => {
          button.current!.focus(); // the Mac's web view doesn't focus a button on click
          open ? setOpen(false) : show();
        }}
        onKeyDown={handleKey}
        onBlur={() => setOpen(false)}
      >
        {options[selected].label}
      </button>
      <ul ref={list} id={`${id}-list`} role="listbox" aria-label={label} className={`select-list ${up ? 'up' : ''}`} hidden={!open}>
        {options.map((o, i) => (
          <li
            key={o.value}
            id={`${id}-${i}`}
            role="option"
            aria-selected={i === selected}
            className={`select-option ${i === active ? 'active' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
            onMouseMove={() => setActive(i)}
            onClick={() => choose(i)}
          >
            {o.label}
            {i === selected && (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
