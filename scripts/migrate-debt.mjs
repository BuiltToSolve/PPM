// One-time migration script to add debtAmount and debtSettled fields to existing sale entries
import { MongoClient } from 'mongodb';

const uri = process.env.MONGODB_URI;

if (!uri) {
  console.error('Error: MONGODB_URI environment variable is required.');
  process.exit(1);
}

async function migrate() {
  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db(process.env.MONGODB_DB_NAME || 'ppm');
  const collection = db.collection('dailySales');

  // Find all entries without debtAmount field
  const sales = await collection.find({ debtAmount: { $exists: false } }).toArray();
  console.log(`Found ${sales.length} entries to migrate`);

  for (const sale of sales) {
    const total = sale.totalAmount || 0;
    const cash = sale.cashAmount || 0;
    const digital = sale.digitalAmount || 0;
    const hp = sale.hpAmount || 0;
    const debtAmount = Math.round((total - cash - digital - hp) * 100) / 100;

    await collection.updateOne(
      { _id: sale._id },
      {
        $set: {
          debtAmount: debtAmount > 0 ? debtAmount : 0,
          debtSettled: debtAmount <= 0,
        },
      }
    );
    console.log(`Migrated ${sale._id}: debt = ${debtAmount > 0 ? debtAmount : 0}`);
  }

  console.log('Migration complete!');
  await client.close();
}

migrate().catch(console.error);
