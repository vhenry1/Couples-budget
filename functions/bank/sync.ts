/** Linking, syncing and disconnecting Teller enrollments. Runs only inside the bank function (owner role). */
import { decryptToken, encryptToken } from './crypto';
import { toImportRow, type ImportRow } from './normalize';
import type { Sql } from './sql';
import { isDisconnected, TellerError, type Teller } from './teller';

export const RECONNECT_MESSAGE = 'Your bank needs you to sign in again.';
const OVERLAP_DAYS = 7;

export type EnrollmentInput = {
  householdId: string; userId: string; accessToken: string; enrollmentId: string; institutionName: string;
};

const isoDate = (d: Date) => d.toISOString().slice(0, 10);
const firstOfMonth = (d: Date) => `${isoDate(d).slice(0, 7)}-01`;

/** Stores (or re-activates) an enrollment, its accounts and encrypted token, then runs the first sync. */
export async function linkEnrollment(
  sql: Sql, teller: Teller, key: string, input: EnrollmentInput, today: Date = new Date(),
): Promise<{ linkId: string; imported: number }> {
  const accounts = await teller.listAccounts(input.accessToken);
  const rows = await sql(
    `insert into bank_links (household_id, user_id, institution_name, teller_enrollment_id, status)
     values ($1, $2, $3, $4, 'active')
     on conflict (teller_enrollment_id) do update
       set status = 'active', last_error = null, institution_name = excluded.institution_name, user_id = excluded.user_id
       where bank_links.household_id = excluded.household_id
     returning id`,
    [input.householdId, input.userId, input.institutionName, input.enrollmentId],
  );
  if (!rows.length) throw new Error('enrollment_belongs_elsewhere');
  const linkId: string = rows[0].id;

  await sql(
    `insert into private.bank_tokens (link_id, token_ciphertext) values ($1, $2)
     on conflict (link_id) do update set token_ciphertext = excluded.token_ciphertext, created_at = now()`,
    [linkId, encryptToken(input.accessToken, key)],
  );
  for (const a of accounts.filter((a) => a.status === 'open')) {
    // `include` is left alone on re-link so people keep their choices.
    await sql(
      `insert into bank_accounts (id, link_id, household_id, name, last_four, type, subtype)
       values ($1, $2, $3, $4, $5, $6, $7)
       on conflict (id) do update set link_id = excluded.link_id, name = excluded.name, last_four = excluded.last_four,
         type = excluded.type, subtype = excluded.subtype`,
      [a.id, linkId, input.householdId, a.name, a.last_four, a.type, a.subtype],
    );
  }
  // The link is saved either way; a failed first sync is recorded on it and retried later.
  const imported = await syncLink(sql, teller, key, linkId, today).then((r) => r.imported, () => 0);
  return { linkId, imported };
}

/** Pulls new posted purchases for one active link into the inbox. Safe to run any number of times. */
export async function syncLink(sql: Sql, teller: Teller, key: string, linkId: string, today: Date = new Date()): Promise<{ imported: number }> {
  const [link] = await sql(
    `select l.id, l.household_id, l.last_synced_at, l.created_at, t.token_ciphertext
     from bank_links l join private.bank_tokens t on t.link_id = l.id
     where l.id = $1 and l.status = 'active'`,
    [linkId],
  );
  if (!link) return { imported: 0 };
  const token = decryptToken(link.token_ciphertext, key);
  // Never reach back before the month the bank was linked: older purchases were never meant to be imported.
  const floor = firstOfMonth(link.last_synced_at ? new Date(link.created_at) : today);
  const overlap = link.last_synced_at
    ? isoDate(new Date(new Date(link.last_synced_at).getTime() - OVERLAP_DAYS * 86_400_000))
    : floor;
  const start = overlap > floor ? overlap : floor;

  let imported = 0;
  try {
    const accounts = await sql(`select id, type from bank_accounts where link_id = $1 and include order by id`, [linkId]);
    for (const acc of accounts) {
      let txs;
      try {
        txs = await teller.listTransactions(token, acc.id, start);
      } catch (e) {
        if (e instanceof TellerError && e.code.startsWith('account.closed')) continue;
        throw e;
      }
      for (const tx of txs) {
        let row: ImportRow | null = null;
        try { row = toImportRow(tx, acc); } catch { continue; } // one malformed transaction shouldn't block the rest
        if (!row) continue;
        const inserted = await sql(
          `insert into imported_transactions (household_id, account_id, teller_id, posted_on, amount_cents, description, merchant, teller_category)
           values ($1, $2, $3, $4, $5, $6, $7, $8)
           on conflict (teller_id) do nothing
           returning id`,
          [link.household_id, row.accountId, row.tellerId, row.postedOn, row.amountCents, row.description, row.merchant, row.tellerCategory],
        );
        imported += inserted.length;
      }
    }
    await sql(`update bank_links set last_synced_at = now(), last_error = null where id = $1`, [linkId]);
    return { imported };
  } catch (e) {
    if (isDisconnected(e)) {
      await sql(`update bank_links set status = 'disconnected', last_error = $2 where id = $1`, [linkId, RECONNECT_MESSAGE]);
      return { imported };
    }
    await sql(`update bank_links set last_error = $2 where id = $1`, [linkId, "Couldn't reach your bank. Try again in a bit."]);
    throw e;
  }
}

async function syncLinks(sql: Sql, teller: Teller, key: string, ids: string[], today: Date) {
  let imported = 0;
  for (const id of ids) {
    try { imported += (await syncLink(sql, teller, key, id, today)).imported; } catch { /* recorded on the link */ }
  }
  return { imported };
}

export async function syncHousehold(sql: Sql, teller: Teller, key: string, householdId: string, today: Date = new Date()) {
  const links = await sql(`select id from bank_links where household_id = $1 and status = 'active'`, [householdId]);
  return syncLinks(sql, teller, key, links.map((l) => l.id), today);
}

export async function syncAll(sql: Sql, teller: Teller, key: string, today: Date = new Date()) {
  const links = await sql(`select id from bank_links where status = 'active'`);
  return syncLinks(sql, teller, key, links.map((l) => l.id), today);
}

/** Revokes Teller access and forgets the token; the link becomes 'removed' and imported purchases stay. False if not this household's link. */
export async function disconnectLink(sql: Sql, teller: Teller, key: string, householdId: string, linkId: string): Promise<boolean> {
  const [link] = await sql(
    `select l.id, t.token_ciphertext from bank_links l left join private.bank_tokens t on t.link_id = l.id
     where l.id = $1 and l.household_id = $2`,
    [linkId, householdId],
  );
  if (!link) return false;
  if (link.token_ciphertext) {
    try {
      await teller.disconnect(decryptToken(link.token_ciphertext, key));
    } catch (e) {
      if (!isDisconnected(e)) throw e; // keep the token so a retry can still revoke it
    }
  }
  await sql(`delete from private.bank_tokens where link_id = $1`, [linkId]);
  await sql(`update bank_links set status = 'removed', last_error = null where id = $1`, [linkId]);
  return true;
}
