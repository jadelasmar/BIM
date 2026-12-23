// Tasklogger users that are shared or test logins rather than people. They start unticked in the
// import checklist; the person can still tick them. (Names only: nothing else of a user is used.)
const SHARED_NAME = /\b(test|tester|default|admin|supervisor|upgrade|support|demo)\b|^bim\b/i;

export function looksLikeSharedAccount(user) {
  return SHARED_NAME.test(user.full_name || "");
}

// Every user, plain people first, shared-looking accounts last, each group by name.
export function sortUsersForImport(users) {
  return [...users].sort(
    (a, b) =>
      Number(looksLikeSharedAccount(a)) - Number(looksLikeSharedAccount(b)) ||
      a.full_name.localeCompare(b.full_name)
  );
}
