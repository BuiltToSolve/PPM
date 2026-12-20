import { NextResponse } from 'next/server';
import { getCollection, ensureIndexes } from '@/lib/db';
import { stationExpenseSchema } from '@/lib/validations';
import { authenticateRequest } from '@/lib/serverAuth';

export async function GET(request) {
  try {
    ensureIndexes().catch(() => {});
    const { searchParams } = new URL(request.url);
    const date = searchParams.get('date');
    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');

    const collection = await getCollection('expenses');
    const filter = {};
    if (date) {
      filter.date = date;
    } else if (startDate && endDate) {
      filter.date = { $gte: startDate, $lte: endDate };
    }

    const expenses = await collection.find(filter).sort({ date: -1, createdAt: -1 }).toArray();
    return NextResponse.json(expenses);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const { user, errorResponse } = await authenticateRequest(request, ['admin', 'manager']);
    if (errorResponse) return errorResponse;

    const rawBody = await request.json();
    const parsed = stationExpenseSchema.safeParse(rawBody);
    if (!parsed.success) {
      const firstError = parsed.error.errors[0];
      return NextResponse.json(
        { error: `${firstError.path.join('.')}: ${firstError.message}` },
        { status: 400 }
      );
    }

    const { date, category, description, amount } = parsed.data;
    const collection = await getCollection('expenses');
    const doc = {
      date,
      category: category.trim(),
      description: description.trim(),
      amount: Math.round(amount * 100) / 100,
      createdBy: user.username || '',
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await collection.insertOne(doc);
    return NextResponse.json({ ...doc, _id: result.insertedId }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
