type User = {
  id: number;
  age: number;
};

const user: User = { id: 1, age: 20 };
user.id = 2;
user.age = user.age + 1;

const result = user.id;
const done = result;
