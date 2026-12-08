const BASE_URL = process.env.TEST_API_URL || 'http://localhost:5000';

async function runTests() {
  console.log('🧪 Starting SiteMaster Pro End-to-End API Security & Workflow Verification...');

  // 1. Login Master Admin
  console.log('\n--- 1. Testing Master Admin Login ---');
  const masterLoginRes = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'master@sitemaster.com', password: 'Password123!' }),
  });
  const masterData = await masterLoginRes.json();
  if (masterLoginRes.status !== 200) throw new Error(`Master login failed: ${JSON.stringify(masterData)}`);
  console.log('✅ Master Admin Logged In. Token received.');
  const masterToken = masterData.token;

  // 2. Login Supervisor
  console.log('\n--- 2. Testing Supervisor Login ---');
  const supLoginRes = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'supervisor@sitemaster.com', password: 'Password123!' }),
  });
  const supData = await supLoginRes.json();
  if (supLoginRes.status !== 200) throw new Error(`Supervisor login failed: ${JSON.stringify(supData)}`);
  console.log('✅ Supervisor Logged In.');
  const supToken = supData.token;
  const assignedSiteId = supData.user.assignedSiteIds[0]._id || supData.user.assignedSiteIds[0];

  // 3. Test Identity Scoping Security (Golden Rule Enforcement)
  console.log('\n--- 3. Testing Site Scoping Security ---');
  const fakeSiteId = '65e9b8f0f1d2c3b4a5e6f7a8';
  const scopeViolationRes = await fetch(`${BASE_URL}/activity/${fakeSiteId}`, {
    headers: { Authorization: `Bearer ${supToken}` },
  });
  console.log(`Site Scoping Check Status Code: ${scopeViolationRes.status} (Expected 403)`);
  if (scopeViolationRes.status === 403) {
    console.log('🔒 Security PASS: Supervisor barred from accessing unassigned site!');
  } else {
    throw new Error('Expected 403 for an unassigned site, received ' + scopeViolationRes.status);
  }

  // 4. Test Stock Transfer (Master -> Site with Unit Cost)
  console.log('\n--- 4. Testing Master -> Site Stock Transfer ---');
  const masterInvRes = await fetch(`${BASE_URL}/inventory/master`, {
    headers: { Authorization: `Bearer ${masterToken}` },
  });
  const masterItems = await masterInvRes.json();
  const masterItem = masterItems[0];

  const transferRes = await fetch(`${BASE_URL}/inventory/transfer`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${masterToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      masterItemId: masterItem._id,
      siteId: assignedSiteId,
      quantity: 50,
    }),
  });
  const transferData = await transferRes.json();
  if (!transferRes.ok) throw new Error('Stock transfer failed with HTTP ' + transferRes.status);
  if (transferRes.status === 200) {
    console.log(`✅ Transfer Successful! 50 ${masterItem.unit} of '${masterItem.name}' transferred to site. Updated Master Pool: ${transferData.updatedMasterQuantity}`);
  }

  // 5. Test Audit Log Grouping
  console.log('\n--- 5. Testing Day-Grouped Audit Log ---');
  const auditRes = await fetch(`${BASE_URL}/audit-log`, {
    headers: { Authorization: `Bearer ${masterToken}` },
  });
  const auditData = await auditRes.json();
  console.log('Available Audit Days:', auditData.availableDays);
  console.log(`Total Audit Log Entries Recorded: ${auditData.allLogs?.length || 0}`);
  if (!auditRes.ok || !auditData.allLogs?.length) throw new Error('Expected persisted audit events');
  if (auditData.allLogs?.length > 0) {
    console.log('✅ Audit Logging System fully operational!');
  }

  console.log('\n🎉 ALL END-TO-END VERIFICATION CHECKS PASSED!');
}

runTests().catch((err) => {
  console.error('❌ Verification Error:', err.message);
});
