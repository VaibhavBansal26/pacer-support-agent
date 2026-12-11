// Stand-in for Salesforce records: orders are read from data/orders.json,
// warranty claims and cases are kept in memory and mirrored to data/*.json.
import fs from "node:fs";
import path from "node:path";

const DATA = path.resolve(import.meta.dirname, "../../data");
const orders = JSON.parse(fs.readFileSync(path.join(DATA, "orders.json"), "utf8"));
const claims = [];
const cases = [];

function persist(name, rows) {
  try { fs.writeFileSync(path.join(DATA, name), JSON.stringify(rows, null, 2)); } catch { /* read-only disk: memory only */ }
}

export function findOrder(orderNumber, email) {
  const o = orders.find((x) => x.orderNumber.toUpperCase() === String(orderNumber).trim().toUpperCase());
  if (!o) return null;
  if (email && o.email.toLowerCase() !== String(email).trim().toLowerCase()) return "email_mismatch";
  return o;
}

export function addClaim(claim) {
  const row = { claimNumber: `WC-${5001 + claims.length}`, status: "Submitted", createdAt: new Date().toISOString(), ...claim };
  claims.push(row);
  persist("claims.json", claims);
  return row;
}

export function addCase(c) {
  const row = { caseNumber: `CS-${7001 + cases.length}`, status: "New", createdAt: new Date().toISOString(), ...c };
  cases.push(row);
  persist("cases.json", cases);
  return row;
}

export const _debug = { claims, cases };
