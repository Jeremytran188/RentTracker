export const conditions = ["New", "Good", "Fair", "Damaged"];

export function newItem() {
  return { id: crypto.randomUUID(), name: "", quantity: 1, condition: "", notes: "" };
}

// Stay dates are inclusive. An empty last handover supersedes older lists.
export function previousInventory(agreements, room, start) {
  if (!room || !start) return [];
  let latest;
  for (const agreement of agreements) {
    if (agreement.room !== room || !agreement.end || agreement.end >= start) continue;
    if (!latest || agreement.end > latest.end) latest = agreement;
  }
  return latest?.inventory ?? [];
}

// Copy descriptions only. Each stay has its own evidence.
export function copyItems(items) {
  return items.map(({ name, quantity, condition, notes }) => ({
    id: crypto.randomUUID(), name, quantity, condition, notes,
  }));
}

export function initialHandover(room, renewal) {
  if (renewal?.room === room?.id && renewal?.inventory?.length)
    return { items: copyItems(renewal.inventory), source: "renewal" };
  if (room?.inventoryTemplate?.length)
    return { items: copyItems(room.inventoryTemplate), source: "template" };
  return { items: [] };
}

function count(value, min, max) {
  const n = Number(value);
  if (String(value).trim() === "" || !Number.isSafeInteger(n) || n < min || n > max)
    throw Error("Check item quantities. Use whole numbers within the available quantity.");
  return n;
}

export function validateItems(items) {
  return items.map(item => {
    const name = item.name.trim();
    if (!name) throw Error("Enter an item name.");
    const quantity = count(item.quantity, 1, Number.MAX_SAFE_INTEGER);
    const normalized = { ...item, name, quantity, notes: item.notes.trim() };
    if (item.check) {
      const returned = count(item.check.returned, 0, quantity);
      const damaged = count(item.check.damaged, 0, returned);
      normalized.check = { returned, damaged, notes: item.check.notes.trim() };
    }
    return normalized;
  });
}

export function returnTotals(items) {
  const totals = { unchecked: 0, missing: 0, damaged: 0 };
  for (const { quantity, check } of items) {
    if (!check) totals.unchecked++;
    else {
      totals.missing += quantity - check.returned;
      totals.damaged += check.damaged;
    }
  }
  return totals;
}

// Only the compressed JPEG generated below may be displayed, never a remote URL.
export function isPhoto(src) {
  return typeof src === "string" && src.length <= 90000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(src);
}

export async function compressPhoto(file) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 12 * 1024 * 1024)
    throw Error("Choose a JPEG, PNG or WebP photo up to 12 MB.");
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    for (const edge of [1024, 768, 512, 320]) {
      const ratio = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
      canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const src = canvas.toDataURL("image/jpeg", 0.75);
      if (isPhoto(src)) return src;
    }
    throw Error("Photo could not be loaded.");
  } finally {
    bitmap.close();
  }
}
