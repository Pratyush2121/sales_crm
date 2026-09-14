import bcrypt from 'bcryptjs';
import User from './models/User.js';
import Site from './models/Site.js';
import PaymentPhase from './models/PaymentPhase.js';
import InventoryItem from './models/InventoryItem.js';
import Activity from './models/Activity.js';
import Request from './models/Request.js';
import AuditLog from './models/AuditLog.js';
import { calculateDay } from './utils/auditHelper.js';

export async function seedDatabase() {
  try {
    const userCount = await User.countDocuments();
    if (userCount > 0) {
      console.log('Database already populated. Skipping seeder.');
      return;
    }

    console.log('Seeding fresh demo database for SiteMaster Pro...');

    // 1. Password Hashing
    const salt = await bcrypt.genSalt(10);
    const defaultPasswordHash = await bcrypt.hash('Password123!', salt);

    // 2. Create Master Admin
    const masterAdmin = await User.create({
      name: 'Rajesh Sharma (Master Admin)',
      email: 'master@sitemaster.com',
      passwordHash: defaultPasswordHash,
      role: 'master_admin',
      assignedSiteIds: [],
    });

    // 3. Create Sample Sites
    const siteA = await Site.create({
      name: 'Skyline Tower Site A',
      location: 'Sector 62, Noida, UP',
      currentPaymentPhase: 'Phase 2 - Foundation Pours',
      createdBy: masterAdmin._id,
    });

    const siteB = await Site.create({
      name: 'Metro Villa Project B',
      location: 'Whitefield, Bengaluru, KA',
      currentPaymentPhase: 'Phase 1 - Land Excavation',
      createdBy: masterAdmin._id,
    });

    // 4. Create Supervisors & Admins
    const supervisorA = await User.create({
      name: 'Amit Verma (Supervisor - Site A)',
      email: 'supervisor@sitemaster.com',
      passwordHash: defaultPasswordHash,
      role: 'supervisor',
      assignedSiteIds: [siteA._id],
    });

    const adminA = await User.create({
      name: 'Priya Mehta (Admin Approver)',
      email: 'admin@sitemaster.com',
      passwordHash: defaultPasswordHash,
      role: 'admin',
      assignedSiteIds: [siteA._id, siteB._id],
    });

    // Link supervisor & admin back to site
    siteA.assignedSupervisorId = supervisorA._id;
    siteA.assignedAdminId = adminA._id;
    await siteA.save();

    siteB.assignedAdminId = adminA._id;
    await siteB.save();

    // 5. Payment Phases for Site A & Site B
    await PaymentPhase.create([
      {
        siteId: siteA._id,
        phaseNumber: 1,
        phaseTitle: 'Phase 1 - Initial Advance & Mobilization',
        amount: 500000,
        status: 'completed',
        setBy: masterAdmin._id,
      },
      {
        siteId: siteA._id,
        phaseNumber: 2,
        phaseTitle: 'Phase 2 - Foundation Pours & Slab 1',
        amount: 750000,
        status: 'in_progress',
        setBy: masterAdmin._id,
      },
      {
        siteId: siteB._id,
        phaseNumber: 1,
        phaseTitle: 'Phase 1 - Land Excavation & Grading',
        amount: 300000,
        status: 'in_progress',
        setBy: masterAdmin._id,
      },
    ]);

    // 6. Master Inventory Pool
    const cementMaster = await InventoryItem.create({
      name: 'Ultratech OPC 53 Grade Cement',
      quantity: 1000,
      unit: 'bags',
      unitCost: 380,
      ownerScope: 'MASTER',
      imageUrl: 'https://images.unsplash.com/photo-1589939705384-5185137a7f0f?w=400',
    });

    const steelMaster = await InventoryItem.create({
      name: 'TMT Steel Bars (12mm)',
      quantity: 50,
      unit: 'tons',
      unitCost: 62000,
      ownerScope: 'MASTER',
      imageUrl: 'https://images.unsplash.com/photo-1504307651254-35680f356dfd?w=400',
    });

    const sandMaster = await InventoryItem.create({
      name: 'M-Sand River Sand',
      quantity: 200,
      unit: 'tons',
      unitCost: 1500,
      ownerScope: 'MASTER',
    });

    // 7. Site Inventory (Transferred)
    await InventoryItem.create([
      {
        name: cementMaster.name,
        quantity: 250,
        unit: 'bags',
        unitCost: cementMaster.unitCost,
        ownerScope: 'site',
        siteId: siteA._id,
        imageUrl: cementMaster.imageUrl,
      },
      {
        name: steelMaster.name,
        quantity: 10,
        unit: 'tons',
        unitCost: steelMaster.unitCost,
        ownerScope: 'site',
        siteId: siteA._id,
        imageUrl: steelMaster.imageUrl,
      },
    ]);

    // 8. Sample Requests
    await Request.create([
      {
        siteId: siteA._id,
        raisedBy: supervisorA._id,
        type: 'material',
        title: 'Need 100 Extra Cement Bags for Pillar 4',
        description: 'Foundation pillar 4 requires extra cement slurry pour due to soil depth.',
        amount: 38000,
        status: 'pending',
      },
      {
        siteId: siteA._id,
        raisedBy: supervisorA._id,
        type: 'expense',
        title: 'Emergency JCB Excavator Diesel Tanking',
        description: 'Diesel purchase receipt for JCB excavation machine on Day 1.',
        amount: 4500,
        status: 'approved',
        reviewedBy: adminA._id,
        comment: 'Approved. Forwarded for reimbursement.',
      },
    ]);

    // 9. Sample Site Activity
    await Activity.create({
      siteId: siteA._id,
      loggedBy: supervisorA._id,
      description: 'Poured RCC concrete for Column C1-C4 foundation. Weather clear, labor team of 18 present.',
      imageUrl: 'https://images.unsplash.com/photo-1541888946425-d0fbb186a5b7?w=600',
      gpsLocation: {
        latitude: 28.6273,
        longitude: 77.3725,
        address: 'Sector 62, Noida, Uttar Pradesh 201309',
      },
      timestamp: new Date(),
    });

    // 10. Initial Audit Logs
    const day1Str = calculateDay();
    await AuditLog.create([
      {
        performedBy: masterAdmin._id,
        userRole: 'master_admin',
        userName: masterAdmin.name,
        action: 'CREATE',
        targetType: 'Site',
        targetId: siteA._id.toString(),
        siteId: siteA._id,
        details: 'Created site Skyline Tower Site A',
        day: day1Str,
      },
      {
        performedBy: supervisorA._id,
        userRole: 'supervisor',
        userName: supervisorA.name,
        action: 'CREATE',
        targetType: 'Activity',
        siteId: siteA._id,
        details: 'Logged RCC concrete foundation activity with geo-tagged photo',
        day: day1Str,
      },
    ]);

    console.log('----------------------------------------------------');
    console.log('✅ Demo Database Seeded Successfully!');
    console.log('Default Accounts (Password for all: Password123!):');
    console.log('1. Master Admin: master@sitemaster.com');
    console.log('2. Admin:        admin@sitemaster.com');
    console.log('3. Supervisor:   supervisor@sitemaster.com');
    console.log('----------------------------------------------------');
  } catch (error) {
    console.error('Database seeding error:', error);
  }
}
