/**
 * Firestore Security Rules Verification Specification (Dirty Dozen Payloads)
 */
export const DIRTY_DOZEN_TESTS = [
  { id: 1, name: 'Unauthenticated username claim', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Unverified email username claim', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'UID spoofing on username claim', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Path variable vs payload username mismatch', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Invalid regex characters in username ID', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Shadow field injection on username claim', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Forged client timestamp on create', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Non-atomic username claim without user profile sync', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Deleting another user username reservation', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Updating another user profile document', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Mutating immutable createdAt on profile update', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Reading or listing another user contacts subcollection', expected: 'PERMISSION_DENIED' },
];
