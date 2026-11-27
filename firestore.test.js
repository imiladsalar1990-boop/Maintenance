const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");
const { test, before, after, beforeEach } = require("node:test");
const fs = require("node:fs");

let testEnv;
const PROJECT_ID = process.env.GCP_PROJECT || "demo-no-project";
const ALICE_UID = "alice_123";
const BOB_UID = "bob_456";

const [emulatorHost, emulatorPortStr] = (process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8085").split(":");
const emulatorPort = parseInt(emulatorPortStr, 10);

before(async () => {
  const rules = fs.readFileSync("./firestore.rules", "utf8");
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: emulatorHost,
      port: emulatorPort,
    },
  });
});

after(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

beforeEach(async () => {
  if (testEnv) {
    await testEnv.clearFirestore();
  }
});

test("Unauthenticated user: cannot read or write any machinery collections", async () => {
  const unauthDb = testEnv.unauthenticatedContext().firestore();
  const past = new Date(Date.now() - 1000);

  await assertFails(unauthDb.collection("users").doc(ALICE_UID).collection("personnel").get());
  await assertFails(unauthDb.collection("users").doc(ALICE_UID).collection("equipment").get());
  await assertFails(unauthDb.collection("users").doc(ALICE_UID).collection("reports").get());
  await assertFails(unauthDb.collection("users").doc(ALICE_UID).collection("obstacles").get());

  await assertFails(
    unauthDb.collection("users").doc(ALICE_UID).collection("personnel").doc("p_1").set({
      userId: ALICE_UID,
      legacyId: "1",
      fullName: "Ali Rezaei",
      personnelCode: "P-101",
      role: "OPERATOR",
      shiftCode: "A",
      active: true,
      createdAt: past,
      updatedAt: past,
    })
  );
});

test("Authenticated owner: valid personnel create, partial active toggle, and update succeed across shifts A-D", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const created = new Date(Date.now() - 10000);

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("personnel").doc("p_1").set({
      userId: ALICE_UID,
      legacyId: "1",
      fullName: "Ali Rezaei",
      personnelCode: "P-101",
      role: "OPERATOR",
      shiftCode: "D",
      active: true,
      phone: "09120000000",
      createdAt: created,
      updatedAt: created,
    })
  );

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("personnel").doc("p_1").update({
      active: false,
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("personnel").doc("p_1").update({
      active: true,
      attendanceStatus: "MISSION",
      activityNote: "Assigned to crane inspection",
      attendanceUpdatedBy: "Supervisor D",
      attendanceDate: "2026/11/26",
      updatedAt: new Date(Date.now() - 800),
    })
  );

  // Reject invalid attendanceStatus
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("personnel").doc("p_1").update({
      attendanceStatus: "UNKNOWN",
      updatedAt: new Date(Date.now() - 700),
    })
  );

  // Reject invalid shift E
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("personnel").doc("p_2").set({
      userId: ALICE_UID,
      legacyId: "2",
      fullName: "Reza",
      personnelCode: "P-102",
      role: "OPERATOR",
      shiftCode: "E",
      active: true,
      createdAt: created,
      updatedAt: created,
    })
  );

  // Reject ghost field or @DocumentId 'id' leakage
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("personnel").doc("p_3").set({
      id: "p_3",
      userId: ALICE_UID,
      legacyId: "3",
      fullName: "Hassan",
      personnelCode: "P-103",
      role: "SUPERVISOR",
      shiftCode: "A",
      active: true,
      createdAt: created,
      updatedAt: created,
    })
  );

  // Reject immutable createdAt modification
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("personnel").doc("p_1").update({
      createdAt: new Date(Date.now() - 500),
      updatedAt: new Date(Date.now() - 500),
    })
  );
});

test("Authenticated owner: valid equipment create, status update, and list query succeed", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const created = new Date(Date.now() - 10000);

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("equipment").doc("eq_775").set({
      userId: ALICE_UID,
      legacyId: "775",
      code: "EQ-775",
      name: "Excavator CAT 336",
      category: "Excavator",
      modelName: "336D",
      shiftCode: "B",
      status: "OPERATIONAL",
      location: "Zone 4",
      notes: "Preserved from legacy JSON",
      createdAt: created,
      updatedAt: created,
    })
  );

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("equipment").doc("eq_775").update({
      status: "MAINTENANCE",
      shiftCode: "D",
      sparePartsCount: 5,
      minSparePartsCount: 2,
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("equipment").doc("eq_775").update({
      sparePartsCount: -1,
      updatedAt: new Date(Date.now() - 500),
    })
  );

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("equipment").get()
  );
});

test("Authenticated owner: valid report create and manager approval update succeed; invalid future timestamp fails", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const created = new Date(Date.now() - 10000);

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("reports").doc("rep_1").set({
      userId: ALICE_UID,
      legacyId: "101",
      title: "Daily Shift Inspection",
      description: "Checked hydraulic pressure",
      shiftCode: "A",
      personnelId: "p_1",
      personnelName: "Ali Rezaei",
      equipmentId: "eq_775",
      equipmentCode: "EQ-775",
      score: 92.5,
      approvalStatus: "PENDING",
      reportDate: "1405-09-04",
      createdAt: created,
      updatedAt: created,
    })
  );

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("reports").doc("rep_1").update({
      approvalStatus: "APPROVED",
      approvedBy: "Manager",
      rejectionReason: "",
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("reports").doc("rep_future").set({
      userId: ALICE_UID,
      legacyId: "102",
      title: "Future Report",
      description: "",
      shiftCode: "A",
      personnelId: "p_1",
      personnelName: "Ali",
      equipmentId: "",
      equipmentCode: "",
      score: 10,
      approvalStatus: "APPROVED",
      reportDate: "1405-09-05",
      createdAt: new Date(Date.now() + 60000),
      updatedAt: new Date(Date.now() + 60000),
    })
  );
});

test("Authenticated owner: valid obstacle create and status update succeed", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const created = new Date(Date.now() - 10000);

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("obstacles").doc("obs_1").set({
      userId: ALICE_UID,
      legacyId: "obs_legacy_1",
      title: "Hydraulic Hose Leak",
      description: "Observed on Shift C",
      shiftCode: "C",
      equipmentId: "eq_775",
      equipmentCode: "EQ-775",
      severity: "HIGH",
      status: "OPEN",
      reportedBy: "Supervisor C",
      createdAt: created,
      updatedAt: created,
    })
  );

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("obstacles").doc("obs_1").update({
      status: "RESOLVED",
      updatedAt: new Date(Date.now() - 1000),
    })
  );
});

test("Cross-user isolation: Bob cannot read or modify Alice's collections", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const past = new Date(Date.now() - 10000);
    await db.collection("users").doc(ALICE_UID).collection("personnel").doc("p_alice").set({
      userId: ALICE_UID,
      legacyId: "1",
      fullName: "Alice Worker",
      personnelCode: "A-1",
      role: "OPERATOR",
      shiftCode: "A",
      active: true,
      createdAt: past,
      updatedAt: past,
    });
  });

  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("personnel").get());
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("personnel").doc("p_alice").get());
  await assertFails(
    bobDb.collection("users").doc(ALICE_UID).collection("personnel").doc("p_alice").update({
      active: false,
      updatedAt: new Date(Date.now() - 1000),
    })
  );
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("equipment").get());
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("reports").get());
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("obstacles").get());
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("supervisor_scores").get());
});

test("Supervisor scores: owner batch create/update succeeds; invalid shift, cross-user, and tampered fields fail", async () => {
  const unauthDb = testEnv.unauthenticatedContext().firestore();
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const created = new Date(Date.now() - 10000);

  await assertFails(unauthDb.collection("users").doc(ALICE_UID).collection("supervisor_scores").get());

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("supervisor_scores").doc("A").set({
      userId: ALICE_UID,
      shiftCode: "A",
      supervisorNames: "Supervisor A",
      activeMemberCount: 3,
      inactiveMemberCount: 1,
      zeroScoreActiveMemberCount: 1,
      approvedReportCount: 2,
      pendingReportCount: 1,
      rejectedReportCount: 0,
      totalActiveScore: 180.0,
      supervisorScore: 60.0,
      memberActivityPercent: 75,
      calculationSignature: "A|Supervisor A|a=3|i=1|z=1|app=2|pend=1|rej=0|tot=180|avg=60",
      formulaSummary: "180 / 3 = 60",
      createdAt: created,
      updatedAt: created,
    })
  );

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("supervisor_scores").doc("A").update({
      supervisorNames: "Supervisor A",
      activeMemberCount: 3,
      inactiveMemberCount: 1,
      zeroScoreActiveMemberCount: 0,
      approvedReportCount: 3,
      pendingReportCount: 0,
      rejectedReportCount: 0,
      totalActiveScore: 270.0,
      supervisorScore: 90.0,
      memberActivityPercent: 75,
      calculationSignature: "A|Supervisor A|a=3|i=1|z=0|app=3|pend=0|rej=0|tot=270|avg=90",
      formulaSummary: "270 / 3 = 90",
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("supervisor_scores").get()
  );

  // Reject invalid shift doc ID 'E'
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("supervisor_scores").doc("E").set({
      userId: ALICE_UID,
      shiftCode: "E",
      supervisorNames: "Invalid",
      activeMemberCount: 1,
      inactiveMemberCount: 0,
      zeroScoreActiveMemberCount: 0,
      approvedReportCount: 1,
      pendingReportCount: 0,
      rejectedReportCount: 0,
      totalActiveScore: 50,
      supervisorScore: 50,
      memberActivityPercent: 100,
      calculationSignature: "sig",
      formulaSummary: "50 / 1",
      createdAt: created,
      updatedAt: created,
    })
  );

  // Reject immutable shiftCode or createdAt tampering on update
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("supervisor_scores").doc("A").update({
      shiftCode: "B",
      updatedAt: new Date(Date.now() - 500),
    })
  );
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("supervisor_scores").doc("A").update({
      createdAt: new Date(Date.now() - 500),
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Reject Bob reading or writing Alice's supervisor scores
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("supervisor_scores").doc("A").get());
  await assertFails(
    bobDb.collection("users").doc(ALICE_UID).collection("supervisor_scores").doc("A").update({
      supervisorScore: 999,
      updatedAt: new Date(Date.now() - 500),
    })
  );
});

test("FCM registrations and report decision notifications: owner allowed; cross-user and invalid status denied", async () => {
  const unauthDb = testEnv.unauthenticatedContext().firestore();
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const created = new Date(Date.now() - 10000);

  await assertFails(unauthDb.collection("users").doc(ALICE_UID).collection("fcm_tokens").get());
  await assertFails(unauthDb.collection("users").doc(ALICE_UID).collection("report_notifications").get());

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("fcm_tokens").doc("android_primary").set({
      userId: ALICE_UID,
      token: "fcm_token_sample_123",
      subscribedShifts: ["A", "B", "C", "D"],
      platform: "android",
      deviceLabel: "Pixel Shift Tablet",
      createdAt: created,
      updatedAt: created,
    })
  );

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("fcm_tokens").doc("android_primary").update({
      token: "fcm_token_sample_456",
      subscribedShifts: ["A", "C"],
      platform: "android",
      deviceLabel: "Pixel Shift Tablet",
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("report_notifications").doc("notif_1").set({
      userId: ALICE_UID,
      reportId: "rep_1",
      reportTitle: "Loader Maintenance Report",
      shiftCode: "A",
      targetTopic: "machinery_shift_A",
      approvalStatus: "APPROVED",
      managerName: "Manager",
      rejectionReason: "",
      recipientName: "Supervisor A",
      dispatchState: "QUEUED",
      readBySupervisor: false,
      createdAt: created,
      updatedAt: created,
    })
  );

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("report_notifications").doc("notif_1").update({
      readBySupervisor: true,
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Reject PENDING status on decision notification
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("report_notifications").doc("notif_bad").set({
      userId: ALICE_UID,
      reportId: "rep_2",
      reportTitle: "Bad Status",
      shiftCode: "B",
      targetTopic: "machinery_shift_B",
      approvalStatus: "PENDING",
      managerName: "Manager",
      rejectionReason: "",
      recipientName: "Supervisor B",
      dispatchState: "QUEUED",
      readBySupervisor: false,
      createdAt: created,
      updatedAt: created,
    })
  );

  // Reject Bob reading or modifying Alice's FCM tokens or notifications
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("fcm_tokens").get());
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("report_notifications").get());
});

test("Shift settings: owner can configure daily report cap; out-of-range limits, shift mismatch, and cross-user fail", async () => {
  const unauthDb = testEnv.unauthenticatedContext().firestore();
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const created = new Date(Date.now() - 10000);

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("shift_settings").doc("A").set({
      userId: ALICE_UID,
      shiftCode: "A",
      dailyReportLimit: 5,
      enforceDailyLimit: true,
      updatedBy: "Supervisor A",
      createdAt: created,
      updatedAt: created,
    })
  );

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("shift_settings").doc("A").update({
      dailyReportLimit: 12,
      enforceDailyLimit: true,
      updatedBy: "Supervisor A",
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Reject dailyReportLimit < 1 or > 500
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("shift_settings").doc("B").set({
      userId: ALICE_UID,
      shiftCode: "B",
      dailyReportLimit: 0,
      enforceDailyLimit: true,
      updatedBy: "Supervisor B",
      createdAt: created,
      updatedAt: created,
    })
  );
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("shift_settings").doc("B").set({
      userId: ALICE_UID,
      shiftCode: "B",
      dailyReportLimit: 501,
      enforceDailyLimit: true,
      updatedBy: "Supervisor B",
      createdAt: created,
      updatedAt: created,
    })
  );

  // Reject shiftId != shiftCode
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("shift_settings").doc("C").set({
      userId: ALICE_UID,
      shiftCode: "D",
      dailyReportLimit: 8,
      enforceDailyLimit: true,
      updatedBy: "Supervisor C",
      createdAt: created,
      updatedAt: created,
    })
  );

  // Reject unauthenticated and cross-user access
  await assertFails(unauthDb.collection("users").doc(ALICE_UID).collection("shift_settings").get());
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("shift_settings").get());
  await assertFails(
    bobDb.collection("users").doc(ALICE_UID).collection("shift_settings").doc("A").update({
      dailyReportLimit: 99,
      enforceDailyLimit: false,
      updatedBy: "Bob",
      updatedAt: new Date(Date.now() - 500),
    })
  );
});



