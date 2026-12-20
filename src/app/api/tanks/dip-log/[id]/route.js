import { NextResponse } from 'next/server';
import { getCollection } from '@/lib/db';
import { ObjectId } from 'mongodb';
import { authenticateRequest } from '@/lib/serverAuth';

export async function DELETE(request, { params }) {
  try {
    const { errorResponse } = await authenticateRequest(request, ['admin']);
    if (errorResponse) return errorResponse;

    const { id } = await params;
    if (!ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'Invalid dip record ID' }, { status: 400 });
    }

    const dipLogsCollection = await getCollection('tankDipLogs');
    const deletedLog = await dipLogsCollection.findOneAndDelete({ _id: new ObjectId(id) });

    if (!deletedLog) {
      return NextResponse.json({ error: 'Tank dip record not found' }, { status: 404 });
    }

    // Re-sync tank's currentStockLiters & lastDipCm to the latest remaining dip log
    if (deletedLog.tankId) {
      const tanksCollection = await getCollection('tanks');
      const tankFilterId = typeof deletedLog.tankId === 'string'
        ? new ObjectId(deletedLog.tankId)
        : deletedLog.tankId;

      const latestRemaining = await dipLogsCollection
        .find({ tankId: tankFilterId })
        .sort({ date: -1, createdAt: -1 })
        .limit(1)
        .toArray();

      if (latestRemaining.length > 0) {
        const latest = latestRemaining[0];
        await tanksCollection.updateOne(
          { _id: tankFilterId },
          {
            $set: {
              currentStockLiters: latest.physicalStockLiters,
              lastDipCm: latest.dipCm,
              updatedAt: new Date(),
            },
          }
        );
      } else if (deletedLog.previousStockLiters !== undefined) {
        await tanksCollection.updateOne(
          { _id: tankFilterId },
          {
            $set: {
              currentStockLiters: deletedLog.previousStockLiters,
              updatedAt: new Date(),
            },
            $unset: { lastDipCm: '' },
          }
        );
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
