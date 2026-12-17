# Misu Firestore Security Specification (Phase 0 TDD)

## 1. Core Data Invariants
1. **PII Isolation**: User profiles (`/users/{userId}`) contain email, DOB, and phone and are strictly readable/writable only by `userId == request.auth.uid` or Super Admin (`isAdmin()`). Email is immutable after creation, and users can never self-assign `role: 'super_admin'` or `role: 'provider_admin'`.
2. **Provider Visibility Gate**: Only providers with `status == 'approved'` are readable by general signed-in patients. Suspended or banned providers immediately vanish from patient queries and are readable only by their `ownerUid` or `isAdmin()`.
3. **Appointment Ownership & Terminal State Locking**: Appointments can only be read by `patientUid == request.auth.uid`, `providerOwnerUid == request.auth.uid`, or `isAdmin()`. Once `status` reaches terminal state (`completed` or `cancelled`), non-admins cannot mutate the appointment.
4. **Medical Report Sensitivity**: Reports (`/testReports/{reportId}`) are strictly private and accessible only to `linkedPatientUid == request.auth.uid`, `providerOwnerUid == request.auth.uid`, or `isAdmin()`. No blanket reads or client-delegated lists exist.
5. **Super Admin Exclusivity**: Only the platform owner (`misbahulbasar1@gmail.com` with `email_verified == true`) or an entry in `/admins/{uid}` has `isAdmin()`. `/auditLogs` are append-only by `isAdmin()` and immutable once created.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Yield PERMISSION_DENIED)
1. **Role Escalation on Create**: Creating `/users/u1` with `{ role: "super_admin" }` as a regular user.
2. **Role Escalation on Update**: Updating `/users/u1` with `{ role: "provider_admin" }`.
3. **Immutable Email Tampering**: Updating `/users/u1` to change `email`.
4. **Cross-User PII Read**: Reading `/users/victim_uid` as `attacker_uid`.
5. **Shadow / Ghost Field Injection**: Updating `/users/u1` with `{ fullName: "Valid", isVerified: true }`.
6. **Spoofed Unverified Admin Email**: Accessing `/auditLogs` with `email == "misbahulbasar1@gmail.com"` and `email_verified == false`.
7. **Unauthorized Provider Creation**: Creating `/providers/fake_hosp` as a non-admin user.
8. **Reading Banned Provider**: Patient reading `/providers/p_banned` where `status == "banned"`.
9. **Spoofed Appointment Ownership**: Creating `/appointments/a1` with `patientUid: "other_user"`.
10. **Mutating Terminal Appointment**: Patient trying to alter `paymentStatus` or `status` on an appointment already marked `completed` or `cancelled`.
11. **Unauthorized Medical Report Scraping**: Listing `/testReports` without matching `linkedPatientUid == request.auth.uid` or `providerOwnerUid == request.auth.uid`.
12. **Oversized Document ID / Resource Poisoning**: Creating any document with a 300-character ID or a 5KB `fullName` string.
