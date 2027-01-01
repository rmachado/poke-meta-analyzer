import { ChevronDown, Search, X } from "lucide-react";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";

export interface ComboboxOption<T> {
  key: string;
  label: string;
  searchText?: string;
  disabled?: boolean;
  data: T;
}

interface SearchableComboboxProps<T> {
  label: string;
  value: string;
  placeholder?: string;
  options: readonly ComboboxOption<T>[];
  onSelect: (option: ComboboxOption<T>) => void;
  onClear?: () => void;
  renderOption?: (option: ComboboxOption<T>, active: boolean) => ReactNode;
  inputRef?: RefObject<HTMLInputElement>;
  disabled?: boolean;
  emptyMessage?: string;
  maxResults?: number;
  className?: string;
  inputClassName?: string;
  testId?: string;
}

export default function SearchableCombobox<T>({
  label,
  value,
  placeholder = "Search…",
  options,
  onSelect,
  onClear,
  renderOption,
  inputRef: externalInputRef,
  disabled = false,
  emptyMessage = "No matches found",
  maxResults = 60,
  className,
  inputClassName,
  testId,
}: SearchableComboboxProps<T>) {
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const internalInputRef = useRef<HTMLInputElement>(null);
  const inputRef = externalInputRef ?? internalInputRef;

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const filtered = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    const matches = trimmed
      ? options.filter((opt) => {
          const hay = (opt.searchText ?? opt.label).toLowerCase();
          return hay.includes(trimmed);
        })
      : options;
    return matches.slice(0, maxResults);
  }, [options, query, maxResults]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  function commitSelection(option: ComboboxOption<T> | undefined) {
    if (!option || option.disabled) return;
    onSelect(option);
    setOpen(false);
    setQuery("");
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      setActiveIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      setActiveIndex((prev) =>
        filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0,
      );
    } else if (e.key === "Enter") {
      if (!open) {
        setOpen(true);
        return;
      }
      e.preventDefault();
      commitSelection(filtered[activeIndex]);
    } else if (e.key === "Escape") {
      setOpen(false);
      setQuery("");
    }
  }

  const displayValue = open ? query : value;

  return (
    <div ref={containerRef} className={`relative ${className ?? ""}`}>
      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-500" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          data-testid={testId}
          disabled={disabled}
          value={displayValue}
          placeholder={open ? value || placeholder : placeholder}
          onFocus={() => {
            if (!disabled && !open) {
              setOpen(true);
              setQuery("");
            }
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          className={`w-full rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-12 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none disabled:opacity-50 ${inputClassName ?? ""}`}
        />
        <div className="absolute right-1.5 flex items-center gap-0.5">
          {value && onClear && !disabled && (
            <button
              type="button"
              aria-label={`Clear ${label}`}
              onClick={() => {
                onClear();
                setQuery("");
                setOpen(false);
              }}
              className="rounded p-0.5 text-slate-500 hover:bg-slate-800 hover:text-slate-200"
            >
              <X className="h-3 w-3" />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            aria-label={`Toggle ${label} options`}
            onClick={() => {
              if (disabled) return;
              if (open) {
                setOpen(false);
                setQuery("");
              } else {
                setOpen(true);
                setQuery("");
                inputRef.current?.focus();
              }
            }}
            className="rounded p-0.5 text-slate-500 hover:text-slate-300 disabled:opacity-50"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {open && !disabled && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={`${label} options`}
          className="absolute z-40 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-slate-700 bg-slate-900 p-1 shadow-2xl"
        >
          {filtered.length === 0 ? (
            <li className="px-2.5 py-2 text-xs text-slate-500">{emptyMessage}</li>
          ) : (
            filtered.map((opt, idx) => {
              const active = idx === activeIndex;
              return (
                <li
                  key={opt.key}
                  role="option"
                  aria-selected={opt.label === value}
                  aria-disabled={opt.disabled || undefined}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onMouseDown={(e) => {
                    // Use mousedown so input blur doesn't swallow the click.
                    e.preventDefault();
                    commitSelection(opt);
                  }}
                  className={`cursor-pointer rounded-md px-2 py-1.5 text-xs transition ${
                    opt.disabled
                      ? "cursor-not-allowed opacity-45"
                      : active
                        ? "bg-sky-500/20 text-sky-100"
                        : "text-slate-200 hover:bg-slate-800"
                  }`}
                >
                  {renderOption ? renderOption(opt, active) : opt.label}
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}
