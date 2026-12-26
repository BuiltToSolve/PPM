import { ObjectId } from 'mongodb';

export function normalizeEntityName(name) {
  return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function roundMoney(val) {
  return Math.round((Number(val) || 0) * 100) / 100;
}

export function toObjectIdOrNull(val) {
  if (!val) return null;
  if (val instanceof ObjectId) return val;
  if (typeof val === 'string' && ObjectId.isValid(val)) {
    return new ObjectId(val);
  }
  return null;
}

/**
 * Resolves a debt entry to a canonical operator or customer ObjectId reference.
 * Falls back cleanly to normalized name matching when IDs are omitted (legacy clients).
 */
export function resolveDebtEntry(entry, { operators = [], customers = [] } = {}) {
  const amt = roundMoney(entry?.amount);
  const settled = Boolean(entry?.settled);
  const rawName = String(entry?.clientName || '').trim() || 'Unknown';
  const normName = normalizeEntityName(rawName);

  const opById = new Map(operators.map((o) => [String(o._id), o]));
  const custById = new Map(customers.map((c) => [String(c._id), c]));

  // 1. Explicit operatorId
  if (entry?.entityType === 'operator' && entry?.operatorId) {
    const op = opById.get(String(entry.operatorId));
    if (op) {
      return {
        entityType: 'operator',
        operatorId: toObjectIdOrNull(op._id),
        customerId: null,
        clientName: op.name,
        amount: amt,
        settled,
      };
    }
  }

  // 2. Explicit customerId
  if (entry?.entityType === 'customer' && entry?.customerId) {
    const cust = custById.get(String(entry.customerId));
    if (cust) {
      return {
        entityType: 'customer',
        operatorId: null,
        customerId: toObjectIdOrNull(cust._id),
        clientName: cust.name,
        amount: amt,
        settled,
      };
    }
  }

  // 3. Fallback by normalized name (operator first, then customer)
  const opByName = operators.find((o) => normalizeEntityName(o.name) === normName);
  if (opByName) {
    return {
      entityType: 'operator',
      operatorId: toObjectIdOrNull(opByName._id),
      customerId: null,
      clientName: opByName.name,
      amount: amt,
      settled,
    };
  }

  const custByName = customers.find((c) => normalizeEntityName(c.name) === normName);
  if (custByName) {
    return {
      entityType: 'customer',
      operatorId: null,
      customerId: toObjectIdOrNull(custByName._id),
      clientName: custByName.name,
      amount: amt,
      settled,
    };
  }

  return {
    entityType: null,
    operatorId: null,
    customerId: null,
    clientName: rawName,
    amount: amt,
    settled,
  };
}

/**
 * Returns a Map<customerIdString, unsettledAmount> for all customer-linked entries.
 */
export function computeUnsettledCustomerBalances(entries = [], saleDebtSettled = false) {
  const map = new Map();
  if (saleDebtSettled || !Array.isArray(entries)) return map;

  for (const e of entries) {
    if (e?.entityType === 'customer' && e?.customerId && !e?.settled) {
      const key = String(e.customerId);
      const prev = map.get(key) || 0;
      map.set(key, roundMoney(prev + (Number(e.amount) || 0)));
    }
  }
  return map;
}

/**
 * Applies the exact net balance delta per customer in the customers collection,
 * clamping decrements at 0 so pre-existing manual payments never push a balance negative.
 */
export async function applyCustomerBalanceDeltas(
  customersCollection,
  oldEntries = [],
  oldSaleSettled = false,
  newEntries = [],
  newSaleSettled = false
) {
  const oldMap = computeUnsettledCustomerBalances(oldEntries, oldSaleSettled);
  const newMap = computeUnsettledCustomerBalances(newEntries, newSaleSettled);

  const allCustomerIds = new Set([...oldMap.keys(), ...newMap.keys()]);
  const now = new Date();

  for (const idStr of allCustomerIds) {
    if (!ObjectId.isValid(idStr)) continue;
    const oldAmt = oldMap.get(idStr) || 0;
    const newAmt = newMap.get(idStr) || 0;
    const delta = roundMoney(newAmt - oldAmt);
    if (delta === 0) continue;

    const oid = new ObjectId(idStr);
    if (delta > 0) {
      await customersCollection.updateOne(
        { _id: oid },
        { $inc: { currentBalance: delta }, $set: { updatedAt: now } }
      );
    } else {
      const cust = await customersCollection.findOne({ _id: oid });
      if (cust) {
        const nextBal = roundMoney(Math.max(0, (Number(cust.currentBalance) || 0) + delta));
        await customersCollection.updateOne(
          { _id: oid },
          { $set: { currentBalance: nextBal, updatedAt: now } }
        );
      }
    }
  }
}
