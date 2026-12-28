import { useLayoutEffect, useRef, useState } from "react";
import { digits } from "./currency.mjs";
import { tr } from "./i18n.mjs";

function format(raw, group, places, pad) {
  if (!raw) return "";
  const [whole, fraction] = raw.split(".");
  const integer = whole.replace(/\B(?=(\d{3})+(?!\d))/g, group);
  if (pad && places) return integer + "." + (fraction || "").padEnd(places, "0");
  return fraction == null ? integer : integer + "." + fraction;
}

export function CurrencyInput({ currency, value, name, required, onChange }) {
  const places = digits(currency);
  const group = currency === "VND" ? "." : ",";
  const grouped = currency === "VND" ? /^\d{1,3}(\.\d{3})+$/ : /^\d{1,3}(,\d{3})+(\.\d+)?$/;
  const raw = String(value);
  const [blurredValue, setBlurredValue] = useState(null);
  const input = useRef(null);
  const caret = useRef(null);
  const display = format(raw, group, places, blurredValue === raw);
  const amount = raw.replace(/\.$/, "");
  const error = Number(raw) > 999999999 ? tr("Maximum allowed: {{limit}}", { limit: 999999999 })
    : raw && required && !Number(raw) ? tr("Minimum allowed: {{limit}}", { limit: 1 / 10 ** places })
    : (raw.split(".")[1]?.length || 0) > places ? tr("Check the decimal places for this currency.")
    : "";

  // Count only editable characters so regrouping doesn't move the cursor past a digit.
  useLayoutEffect(() => {
    input.current.setCustomValidity(error);
    if (caret.current == null) return;
    let position = 0;
    for (let left = caret.current; left > 0 && position < display.length;) {
      if (display[position++] !== group) left--;
    }
    input.current.setSelectionRange(position, position);
    caret.current = null;
  });

  function edit(event) {
    const { value: text, selectionStart } = event.target;
    const { inputType, data } = event.nativeEvent;
    let next = text.replaceAll(group, "");
    let cursor = text.slice(0, selectionStart).replaceAll(group, "").length;

    // Deleting a separator alone should remove the adjacent digit.
    if (next === display.replaceAll(group, "") && text.length === display.length - 1 && inputType?.startsWith("delete")) {
      const index = cursor - (inputType === "deleteContentBackward" ? 1 : 0);
      next = next.slice(0, index) + next.slice(index + 1);
      cursor = index;
    }
    if (data?.includes(group) && !grouped.test(data)) return;
    if (!/^\d*(\.\d*)?$/.test(next) || (!places && next.includes("."))) return;
    if (next.startsWith(".")) {
      next = "0" + next;
      cursor++;
    }
    const normalized = next.replace(/^0+(?=\d)/, "");
    caret.current = cursor - (next.length - normalized.length);
    setBlurredValue(null);
    onChange({ target: { name, value: normalized } });
  }

  function checkPaste(event) {
    // Some browsers omit pasted text from InputEvent.data. Validate before stripping groups.
    const text = event.clipboardData.getData("text");
    if (text.includes(group) && !grouped.test(text)) event.preventDefault();
  }

  return <input ref={input} name={name} required={required} type="text"
    inputMode={places ? "decimal" : "numeric"} value={display} data-amount={amount}
    onPaste={checkPaste} onChange={edit} onBlur={() => setBlurredValue(raw)} />;
}
