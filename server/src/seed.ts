import mongoose from 'mongoose';
import * as bcrypt from 'bcryptjs';
import { isLocalMongoUri, redactMongoUri } from './core/mongo-uri';

type Db = mongoose.mongo.Db;

export function assertSeedAllowed() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PROD_SEED !== 'true') {
    throw new Error('Seeding is blocked when NODE_ENV=production. Set ALLOW_PROD_SEED=true to override.');
  }
}

// The demo seed deletes data, so by default it only runs against a database on
// this machine or a docker-compose service. NODE_ENV alone is not enough: a
// shell with a production MONGODB_URI but no NODE_ENV would otherwise wipe it.
export function assertSeedTargetAllowed(uri: string) {
  if (!isLocalMongoUri(uri) && process.env.SEED_ALLOW_REMOTE !== 'true') {
    throw new Error(
      `Refusing to seed ${redactMongoUri(uri)}: the demo seed deletes data and only runs against a local database. ` +
        'Set SEED_ALLOW_REMOTE=true if this really is a throwaway database.',
    );
  }
}

/**
 * Wipes the seeded collections and inserts the baseline dev/test data set
 * (2 tenants, admins, a rep, catalog, outlets, ...). Used by `pnpm seed` and
 * by the integration specs (in-process, no child process).
 */
export async function seedDatabase(db: Db, opts: { quiet?: boolean } = {}) {
  assertSeedAllowed();
  const log = (...args: any[]) => { if (!opts.quiet) console.log(...args); };

  // Clear existing data (but do not clear collections that we aren't seeding or that shouldn't exist)
  log('Clearing existing data...');
  const collections = ['inventory', 'schemes', 'targets', 'tenants', 'hierarchy_nodes', 'users', 'products', 'price_lists', 'distributors', 'outlets', 'beats', 'inventory_batches', 'settings', 'onboarding_states', 'orders', 'attendance', 'visits', 'collections', 'claims', 'exports'];
  for (const collectionName of collections) {
    try {
      await db.collection(collectionName).deleteMany({});
    } catch (e) {
      log(`Collection ${collectionName} might not exist yet.`);
    }
  }

  // 1. Tenants (Organizations)
  const tenant1 = await db.collection('tenants').insertOne({
    name: 'Bharat Foods Pvt Ltd',
    status: 'Active',
    plan: 'Enterprise',
    // The demo org has more than the schema's default 10 users.
    subscriptionUsersLimit: 50,
    timezone: 'Asia/Kolkata',
    currency: 'INR',
    createdAt: new Date(),
    updatedAt: new Date()
  });
  
  const tenant2 = await db.collection('tenants').insertOne({
    name: 'Raj Pharma Distributors',
    status: 'Active',
    plan: 'Growth',
    timezone: 'Asia/Kolkata',
    currency: 'INR',
    createdAt: new Date(),
    updatedAt: new Date()
  });

  const org1Id = tenant1.insertedId.toString();
  const org2Id = tenant2.insertedId.toString();

  // 1a. Global Super Admin (Not tied to one org, but we'll put them in a special state or assign org1Id as per standard mongoose requirements if organizationId is required)
  const defaultPassword = await bcrypt.hash('password123', 10);
  await db.collection('users').insertOne({
    organizationId: org1Id, // Technically super admin can switch context or is exempt, but schema requires it
    name: 'Global Super Admin',
    email: 'superadmin@bharatsales.com',
    password: defaultPassword,
    role: 'Super Admin',
    platformAdmin: true,
    status: 'Active',
    createdAt: new Date(),
    updatedAt: new Date()
  });

  // 2. Hierarchy for org1 (Bharat Foods Pvt Ltd)
  const zoneId = (await db.collection('hierarchy_nodes').insertOne({
    organizationId: org1Id, name: 'North Zone', level: 'Zone', status: 'Active', createdAt: new Date(), updatedAt: new Date()
  })).insertedId.toString();

  const regionId = (await db.collection('hierarchy_nodes').insertOne({
    organizationId: org1Id, name: 'Delhi NCR', level: 'Region', parentId: zoneId, status: 'Active', createdAt: new Date(), updatedAt: new Date()
  })).insertedId.toString();

  const areaId = (await db.collection('hierarchy_nodes').insertOne({
    organizationId: org1Id, name: 'South Delhi', level: 'Area', parentId: regionId, status: 'Active', createdAt: new Date(), updatedAt: new Date()
  })).insertedId.toString();

  const territoryId = (await db.collection('hierarchy_nodes').insertOne({
    organizationId: org1Id, name: 'Saket', level: 'Territory', parentId: areaId, status: 'Active', createdAt: new Date(), updatedAt: new Date()
  })).insertedId.toString();

  // 3. Users for org1
  await db.collection('users').insertMany([
    {
      organizationId: org1Id,
      name: 'Bharat Admin',
      email: 'admin@bharatfoods.com',
      password: defaultPassword,
      role: 'Organization Admin', // Org Owner
      status: 'Active',
      createdAt: new Date(),
      updatedAt: new Date()
    },
    {
      organizationId: org1Id,
      name: 'National Head',
      email: 'nsm@bharatfoods.com',
      password: defaultPassword,
      role: 'Sales Manager',
      status: 'Active',
      createdAt: new Date(),
      updatedAt: new Date()
    },
    {
      organizationId: org1Id,
      name: 'Zonal Head North',
      email: 'zsm@bharatfoods.com',
      password: defaultPassword,
      role: 'Sales Manager',
      territoryIds: [zoneId],
      status: 'Active',
      createdAt: new Date(),
      updatedAt: new Date()
    },
    {
      organizationId: org1Id,
      name: 'Regional Head Delhi',
      email: 'rm@bharatfoods.com',
      password: defaultPassword,
      role: 'Sales Manager',
      territoryIds: [regionId],
      status: 'Active',
      createdAt: new Date(),
      updatedAt: new Date()
    },
    {
      organizationId: org1Id,
      name: 'Area Head South Delhi',
      email: 'asm@bharatfoods.com',
      password: defaultPassword,
      role: 'Sales Manager',
      territoryIds: [areaId],
      status: 'Active',
      createdAt: new Date(),
      updatedAt: new Date()
    },
    {
      organizationId: org1Id,
      name: 'Sales Rep Saket',
      email: 'rep@bharatfoods.com',
      password: defaultPassword,
      role: 'Sales Representative',
      territoryIds: [territoryId],
      status: 'Active',
      createdAt: new Date(),
      updatedAt: new Date()
    },
    {
      organizationId: org1Id,
      name: 'Finance Controller',
      email: 'finance@bharatfoods.com',
      password: defaultPassword,
      role: 'Organization Admin',
      status: 'Active',
      createdAt: new Date(),
      updatedAt: new Date()
    },
    {
      organizationId: org1Id,
      name: 'External Auditor',
      email: 'audit@bharatfoods.com',
      password: defaultPassword,
      role: 'Organization Admin',
      status: 'Active',
      createdAt: new Date(),
      updatedAt: new Date()
    }
  ]);

  // Users for org2 (Raj Pharma)
  await db.collection('users').insertOne({
    organizationId: org2Id,
    name: 'Raj Admin',
    email: 'admin@rajpharma.com',
    password: defaultPassword,
    role: 'Organization Admin', // Org Owner
    status: 'Active',
    createdAt: new Date(),
    updatedAt: new Date()
  });

  // 4. Distributors & Outlets for org1
  const distributorId = (await db.collection('distributors').insertOne({
    organizationId: org1Id,
    name: 'Saket Distributors',
    code: 'DIST-001',
    territoryId: territoryId,
    status: 'Active',
    contactPerson: 'Raj Kumar',
    mobile: '9876543210',
    createdAt: new Date(),
    updatedAt: new Date()
  })).insertedId.toString();

  // Distributor users. distributorId links them to their distributor: without
  // it they cannot see or act on any order routed to it.
  await db.collection('users').insertMany([
    {
      organizationId: org1Id,
      name: 'Distributor Owner Saket',
      email: 'owner@saketdist.com',
      password: defaultPassword,
      role: 'Distributor',
      distributorId,
      territoryIds: [territoryId],
      status: 'Active',
      createdAt: new Date(),
      updatedAt: new Date()
    },
    {
      organizationId: org1Id,
      name: 'Distributor Staff Saket',
      email: 'staff@saketdist.com',
      password: defaultPassword,
      role: 'Distributor',
      distributorId,
      territoryIds: [territoryId],
      status: 'Active',
      createdAt: new Date(),
      updatedAt: new Date()
    }
  ]);

  const outletId = (await db.collection('outlets').insertOne({
    organizationId: org1Id,
    name: 'Aggarwal Stores',
    type: 'Retail',
    status: 'Active',
    territoryId: territoryId,
    commercial: {
      assignedDistributorId: distributorId,
      creditLimit: 50000
    },
    location: {
      address: 'Select City Walk, Saket',
      city: 'New Delhi',
      state: 'Delhi',
      coordinates: { lat: 28.5284, lng: 77.2183 }
    },
    createdAt: new Date(),
    updatedAt: new Date()
  })).insertedId.toString();

  // 5. Beats
  await db.collection('beats').insertOne({
    organizationId: org1Id,
    name: 'Saket Monday Beat',
    territoryId: territoryId,
    schedule: ['Monday'],
    outlets: [outletId],
    status: 'Active',
    createdAt: new Date(),
    updatedAt: new Date()
  });

  // 6. Products, Price Lists, GST, Inventory Batches
  const products = [];
  for (let i = 1; i <= 20; i++) {
    const isInterState = i % 2 === 0;
    const prodRes = await db.collection('products').insertOne({
      organizationId: org1Id,
      name: `Premium Product ${i}`,
      sku: `SKU-PROD-${String(i).padStart(2, '0')}`,
      category: i % 2 === 0 ? 'Food' : 'Personal Care',
      pricing: { 
        mrp: 50 + (i * 10), 
        ptr: 40 + (i * 8), 
        basePrice: 40 + (i * 8), 
        gstPercentage: i % 3 === 0 ? 12 : 18 
      },
      hsnCode: `HSN${1000 + i}`,
      status: 'Active',
      createdAt: new Date(),
      updatedAt: new Date()
    });
    products.push(prodRes.insertedId.toString());

    await db.collection('inventory').insertOne({
      organizationId: org1Id,
      productId: prodRes.insertedId.toString(),
      productName: `Premium Product ${i}`,
      sku: `SKU-PROD-${String(i).padStart(2, '0')}`,
      warehouseId: 'WH-01',
      batch: `BATCH2026-${i}`,
      stock: 1000 + (i * 50),
      reservedStock: 0,
      expiry: '2027-01-01',
      status: 'Active',
      createdAt: new Date(),
      updatedAt: new Date()
    });
  }
  const productId = products[0];

  // 6b. Schemes
  await db.collection('schemes').insertOne({
    organizationId: org1Id,
    name: 'Summer Bonanza 2026',
    description: 'Buy 10 get 1 free',
    type: 'Quantity',
    minQuantity: 10,
    freeQuantity: 1,
    applicableProducts: [productId],
    startDate: new Date('2026-01-01'),
    endDate: new Date('2026-12-31'),
    status: 'Active',
    createdAt: new Date(),
    updatedAt: new Date()
  });

  // 6c. Targets
  await db.collection('targets').insertOne({
    organizationId: org1Id,
    userId: (await db.collection('users').findOne({ email: 'rep@bharatfoods.com' }))?._id?.toString(),
    metric: 'Sales Value',
    targetAmount: 500000,
    achievedAmount: 150000,
    period: 'Monthly',
    startDate: new Date('2026-07-01'),
    endDate: new Date('2026-07-31'),
    status: 'Active',
    createdAt: new Date(),
    updatedAt: new Date()
  });

  // 6d. Orders in multiple statuses
  await db.collection('orders').insertOne({
    orderNumber: `ORD-${Date.now()}`,
    organizationId: org1Id,
    outletId: outletId,
    // Shaped like OrderSchema (raw insert bypasses Mongoose validation): the
    // line carries its name/SKU snapshot and the order its totals, so lists,
    // analytics and dashboards show "Premium Product 1" and ₹2,832, not a
    // raw product id and ₹0.
    idempotencyKey: `seed-order-${Date.now()}`,
    createdByUserId: (await db.collection('users').findOne({ email: 'rep@bharatfoods.com' }))?._id?.toString(),
    items: [{
      productId: productId, sku: 'SKU-PROD-01', name: 'Premium Product 1',
      quantity: 50, unitPrice: 48, discount: 0,
      gstPercentage: 18, cgstAmount: 216, sgstAmount: 216, igstAmount: 0,
      subTotal: 2400, total: 2832, allocations: [],
    }],
    totals: { subTotal: 2400, discountTotal: 0, cgstTotal: 216, sgstTotal: 216, igstTotal: 0, grandTotal: 2832 },
    status: 'Approved',
    createdAt: new Date(Date.now() - 86400000),
    updatedAt: new Date(Date.now() - 86400000)
  });

  await db.collection('inventory').insertOne({
    organizationId: org1Id,
    productId: productId,
    productName: 'Premium Product 1',
    sku: 'SKU-PROD-01',
    warehouseId: 'WH-01',
    batch: 'BATCH2026A',
    stock: 1000,
    reservedStock: 0,
    expiry: '2027-01-01',
    status: 'Active',
    createdAt: new Date(),
    updatedAt: new Date()
  });

  // 7. Organization Policies
  await db.collection('settings').insertOne({
    organizationId: org1Id,
    companyName: 'Bharat Foods Pvt Ltd',
    industry: 'FMCG',
    timezone: 'Asia/Kolkata',
    currency: 'INR',
    fiscalYearStart: '04-01',
    geofenceRadius: '50', // 50 meters
    gpsAccuracy: '20', // Requires 20m accuracy or better
    workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    shiftStart: '09:00',
    shiftEnd: '18:00',
    orderApprovalThreshold: '10000',
    discountAuthority: '10',
    createdAt: new Date(),
    updatedAt: new Date()
  });

  log('Database seeded successfully.');

  log('\n--- SEED DATA CREDENTIALS ---');
  log('Global Super Admin : superadmin@bharatsales.com');
  log('Org 1 Admin        : admin@bharatfoods.com');
  log('Sales Rep          : rep@bharatfoods.com');
  log('Org 2 Admin        : admin@rajpharma.com');
  log('All Passwords      : password123');

  return { org1Id, org2Id };
}

async function main() {
  assertSeedAllowed();
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/bharatsales';
  assertSeedTargetAllowed(uri);
  await mongoose.connect(uri);
  console.log('Connected to MongoDB:', redactMongoUri(uri));
  const db = mongoose.connection.db;
  if (!db) {
    throw new Error('Database connection not established');
  }
  await seedDatabase(db);
  await mongoose.disconnect();
}

if (require.main === module) {
  main()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Failed to seed database:', err);
      process.exit(1);
    });
}
