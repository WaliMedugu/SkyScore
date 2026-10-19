// Create a staff account from the command line, for example the first administrator of a new installation:
//
//   npm run staff:add -- --email ada@bank.example --name "Ada Obi" --role admin --title "Head of agri lending"
//
// Needs DATABASE_URL, SUPABASE_URL and SUPABASE_SECRET_KEY. Prints the one-time password once; the person
// changes it at first sign-in. Every later account can be created from the console (Staff page).
import { parseArgs } from "node:util";
import { ROLES, type Role } from "../auth.ts";
import { closeDb } from "../db.ts";
import { createStaff } from "../staff.ts";

const { values: a } = parseArgs({
  options: {
    email: { type: "string" },
    name: { type: "string" },
    role: { type: "string", default: "admin" },
    title: { type: "string" },
    phone: { type: "string" },
    dealer: { type: "string" },
  },
});

if (!a.email || !a.name || !ROLES.includes(a.role as Role)) {
  console.error(`Usage: npm run staff:add -- --email <email> --name "<full name>" [--role ${ROLES.join("|")}] [--title <job title>] [--phone <phone>] [--dealer <dealer id>]`);
  process.exit(1);
}

try {
  const { staff, temporaryPassword } = await createStaff(
    { email: a.email, fullName: a.name, role: a.role as Role, title: a.title, phone: a.phone, dealerId: a.dealer ?? null },
    null,
  );
  console.log(`\n${staff.name} <${staff.email}> can now sign in as ${staff.role}.`);
  console.log(`One-time password: ${temporaryPassword}`);
  console.log("Hand it over in person or by phone. It must be changed at first sign-in.\n");
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await closeDb();
}
