import Link from "next/link";
import { notFound } from "next/navigation";
import { getContext, frequentCategories } from "@/lib/server/context";
import { Shell, Header } from "../../ui/Shell";
import { IconChevronLeft } from "../../ui/Icons";
import { TxnForm, type TxnRow } from "../../TxnForm";
import { sgtDate } from "@/lib/format";

const STATUS: Record<string, string> = { pending: "Waiting for review", confirmed: "Accepted", rejected: "Rejected" };

export default async function TransactionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { db, uid, categories, households, projects, trips, adhocBuckets, pendingCount } = await getContext();
  const { data } = await db.from("transactions")
    .select("*, source_emails(subject, from_address, body_text), shared_shares(person_name, amount, settled_at)")
    .eq("id", id).eq("user_id", uid).maybeSingle();
  if (!data) notFound();
  const t = data as TxnRow & { duplicate_of: string | null; reviewed_at: string | null };
  // Why a spend isn't counted, so it's clear whether to include it again.
  let sub = STATUS[t.status] ?? t.status;
  if (t.status === "rejected") {
    if (t.duplicate_of) {
      const dup = (await db.from("transactions").select("merchant, kind").eq("id", t.duplicate_of).maybeSingle()).data;
      sub = t.kind === "hold" ? `Hold settled by ${dup?.merchant ?? "the final bill"}` : `Duplicate of ${dup?.merchant ?? "another spend"}`;
    } else if (t.description?.includes("Reversed by the bank")) {
      sub = "Reversed by the bank";
    } else {
      const log = (await db.from("decision_log").select("decided_at").eq("transaction_id", t.id).eq("decision", "reject")
        .order("decided_at", { ascending: false }).limit(1).maybeSingle()).data;
      const when = log?.decided_at ?? t.reviewed_at;
      sub = when ? `Rejected by you · ${sgtDate(when)}` : "Rejected";
    }
  }
  return (
    <Shell active="activity" pending={pendingCount}>
      <Link href="/transactions" className="btn plain" style={{ marginLeft: -8 }}><IconChevronLeft />Activity</Link>
      <Header title="Transaction" sub={sub} />
      <TxnForm txn={t} categories={categories} households={households} projects={projects} trips={trips} buckets={adhocBuckets} frequent={await frequentCategories(db, uid)} returnTo="/transactions" mode="edit" />
    </Shell>
  );
}
