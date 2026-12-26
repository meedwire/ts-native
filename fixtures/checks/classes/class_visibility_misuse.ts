class Parent {
  private secret = 1;
  protected middle = 2;
}

function read(parent: Parent) {
  return parent.secret + parent.middle;
}
