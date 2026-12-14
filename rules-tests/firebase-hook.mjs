// Makes the frontend source files (which the logic tests import directly) use the SAME copy of the
// "firebase" package as the test environment. Two copies would make Firestore objects from one fail the other's type checks.
import { register } from "node:module";
register("./firebase-hook-impl.mjs", import.meta.url);
