import { NextResponse } from 'next/server';
import { getCollection } from '@/lib/db';
import { ObjectId } from 'mongodb';
import { authenticateRequest } from '@/lib/serverAuth';

export async function PUT(request, { params }) {
  try {
    const { user, errorResponse } = await authenticateRequest(request, ['admin', 'manager']);
    if (errorResponse) return errorResponse;

    const { id } = await params;
    const body = await request.json();
    const { name, phone, active, monthlySalary } = body;

    const collection = await getCollection('operators');
    const updateData = { updatedAt: new Date() };

    if (name !== undefined) updateData.name = name.trim();
    if (phone !== undefined) updateData.phone = phone.trim();
    if (active !== undefined) updateData.active = active;
    if (monthlySalary !== undefined) {
      if (user.role !== 'admin') {
        return NextResponse.json({ error: 'Only admins can update monthly salary' }, { status: 403 });
      }
      const salary = Math.round((parseFloat(monthlySalary) || 0) * 100) / 100;
      if (salary < 0) {
        return NextResponse.json({ error: 'Salary cannot be negative' }, { status: 400 });
      }
      updateData.monthlySalary = salary;
    }

    const result = await collection.findOneAndUpdate(
      { _id: new ObjectId(id), deleted: { $ne: true } },
      { $set: updateData },
      { returnDocument: 'after' }
    );

    if (!result) {
      return NextResponse.json({ error: 'Operator not found' }, { status: 404 });
    }

    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(request, { params }) {
  try {
    const { errorResponse } = await authenticateRequest(request, ['admin']);
    if (errorResponse) return errorResponse;

    const { id } = await params;
    const collection = await getCollection('operators');

    // Soft delete - mark as deleted & inactive (preserves historical sales, debts, and reports)
    const result = await collection.findOneAndUpdate(
      { _id: new ObjectId(id), deleted: { $ne: true } },
      { $set: { active: false, deleted: true, updatedAt: new Date() } },
      { returnDocument: 'after' }
    );

    if (!result) {
      return NextResponse.json({ error: 'Operator not found' }, { status: 404 });
    }

    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
