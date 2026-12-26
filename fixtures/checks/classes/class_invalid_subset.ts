@sealed
class Decorated {
  value = 1;
}

class WithAccessor {
  get value(): number {
    return 1;
  }
}

class WithStaticBlock {
  static {
    const _x = 1;
  }
}

declare let changing: string;
class ComputedMember {
  [changing] = 1;
}

class PrivateField {
  #value = 1;
}
