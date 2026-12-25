// Initiate the single-node replica set for local development (needed for transactions)
const run = async () => {
  const { MongoClient } = await import('mongodb');
  const client = new MongoClient('mongodb://127.0.0.1:27017/?directConnection=true');
  await client.connect();
  const admin = client.db('admin').admin();
  try {
    const status = await admin.command({ replSetGetStatus: 1 });
    console.log('Replica set already initialized:', status.set);
  } catch {
    const res = await admin.command({ replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: '127.0.0.1:27017' }] } });
    console.log('Initiate result:', JSON.stringify(res));
  }
  // wait until PRIMARY
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    try {
      const st = await admin.command({ replSetGetStatus: 1 });
      const primary = st.members.find((m) => m.stateStr === 'PRIMARY');
      if (primary) {
        console.log('PRIMARY ready');
        break;
      }
    } catch {}
  }
  await client.close();
  process.exit(0);
};
run().catch((e) => { console.error(e.message); process.exit(1); });
