interface OptionalPerson { name: string; age?: number; }
function invalidAge(user: OptionalPerson): number { return user?.age; }
export {};
