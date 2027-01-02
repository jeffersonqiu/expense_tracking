import type { IncomingEmail } from "../../src/lib/pipeline/types";

// myBCA "Internet Transaction Journal" emails, anonymised (names, amounts, account digits and
// references are made up). The body is a table; getPlainBody() gives it with pipes. Two layouts
// are covered: "| Label | : | value |" rows and "Label: value |" runs.
const rowsA = (rows: [string, string][]) =>
  `Hi JEFFERSON,\n\nYou just made a transaction through myBCA.\n\n${rows.map(([k, v]) => `| ${k} | : | ${v} |`).join("\n")}\n\nThank you for using myBCA.\nPT Bank Central Asia Tbk - NPWP 00.000.000.0-000.000`;
const rowsB = (rows: [string, string][]) =>
  `Hello JEFFERSON, You just made a transaction through myBCA. ${rows.map(([k, v]) => `${k}: ${v}`).join(" | ")} | Thank you for using myBCA.`;

const base = { from: "BCA <bca@bca.co.id>", subject: "Internet Transaction Journal", labels: ["INBOX"] };

const qrisRows: [string, string][] = [
  ["Status", "Successful"], ["Transaction Date", "28 Dec 2026 20:54:59"], ["Transaction Type", "QRIS Payment"],
  ["Payment to", "TOKO CONTOH"], ["Merchant Location", "JAKARTA TIMUR, 13160, ID"], ["Acquirer", "DOKU"],
  ["Merchant PAN", "9360000000000000000"], ["Terminal ID", "A0000000"], ["Source of Fund", "TAHAPAN XPRESI - 0000****00"],
  ["Customer PAN", "9360001400000000000"], ["Total Payment", "IDR 123,400.00"], ["RRN", "000000000000"],
  ["Reference No.", "00000000QRS000000000"],
];
export const bcaQris: IncomingEmail = { ...base, messageId: "bca-q", date: "2026-12-28T13:55:10Z", text: rowsA(qrisRows) };
export const bcaQrisB: IncomingEmail = { ...base, messageId: "bca-qb", date: "2026-12-28T13:55:10Z", text: rowsB(qrisRows) };

const bcaToBcaRows: [string, string][] = [
  ["Status", "Successful"], ["Transaction Date", "01 Jan 2027 15:25:01"], ["Transfer Type", "Transfer to BCA Account"],
  ["Source of Fund", "0000xxxx00"], ["Source Currency", "IDR - Indonesian Rupiah"], ["Beneficiary Account", "0000000000"],
  ["Transfer Currency", "IDR"], ["Beneficiary Name", "SITI CONTOH"], ["Save to Beneficiary List", "No"],
  ["Transfer Amount", "IDR 56,000.00"], ["Remarks", "-"], ["Reference No.", "00000000TRF000000000"],
];
export const bcaTransfer: IncomingEmail = { ...base, messageId: "bca-t", date: "2027-01-01T08:25:12Z", text: rowsA(bcaToBcaRows) };
export const bcaTransferB: IncomingEmail = { ...base, messageId: "bca-tb", date: "2027-01-01T08:25:12Z", text: rowsB(bcaToBcaRows) };

const interbank = (name: string): [string, string][] => [
  ["Status", "Successful"], ["Transaction Date", "24 May 2026 10:11:12"], ["Transfer Type", "Transfer to MAYBANK (D/H BII)"],
  ["Source of Fund", "0000xxxx00"], ["Beneficiary Account", ""], ["Beneficiary Name", name],
  ["Beneficiary Bank", "MAYBANK (D/H BII)"], ["Beneficiary Account No.", "0000000000"], ["Amount", "IDR 2,500,000.00"],
  ["Fee", "IDR 6,500.00"], ["Transfer Method", "Realtime Online"], ["Remarks", "3 dari 12"], ["Reference No.", "00000000TRF000000001"],
];
export const bcaInterbankOwn: IncomingEmail = { ...base, messageId: "bca-i", date: "2026-05-24T03:11:20Z", text: rowsA(interbank("JEFFERSON")) };
export const bcaInterbankOwnB: IncomingEmail = { ...base, messageId: "bca-ib", date: "2026-05-24T03:11:20Z", text: rowsB(interbank("JEFFERSON")) };
export const bcaInterbankOther: IncomingEmail = { ...base, messageId: "bca-io", date: "2026-05-24T03:11:20Z", text: rowsA(interbank("BUDI CONTOH")) };

export const bcaUnknownType: IncomingEmail = { ...base, messageId: "bca-u", date: "2026-05-24T03:11:20Z",
  text: rowsA([["Status", "Successful"], ["Transaction Date", "24 May 2026 10:11:12"], ["Transaction Type", "Virtual Account Payment"], ["Company", "CONTOH PT"], ["Total Payment", "IDR 75,000.00"]]) };
export const bcaFailed: IncomingEmail = { ...base, messageId: "bca-f", date: "2026-12-28T13:55:10Z",
  text: rowsA(qrisRows.map(([k, v]) => [k, k === "Status" ? "Failed" : v])) };
