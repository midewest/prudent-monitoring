import "server-only";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export const PROFILE_COLUMNS = "id, name, sector, location, registration_number, contact_name, contact_email";

/** An investee business. Row-level security shows it to Prudent, to itself, and to the investors on its transactions. */
export const investeeProfile = z
  .object({
    id: z.string(), name: z.string(), sector: z.string().nullable(), location: z.string().nullable(),
    registration_number: z.string().nullable(), contact_name: z.string().nullable(), contact_email: z.string().nullable(),
  })
  .transform((row) => ({
    id: row.id, name: row.name, sector: row.sector, location: row.location,
    registrationNumber: row.registration_number, contactName: row.contact_name, contactEmail: row.contact_email,
  }));
export type Investee = z.output<typeof investeeProfile>;

/** Every investee, by name. For Prudent: anyone else is given only those they may see. */
export async function listInvestees(): Promise<Investee[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("organizations").select(PROFILE_COLUMNS).eq("type", "investee").order("name").order("id");
  if (error) throw new Error(`Could not load investees: ${error.message}`);
  return z.array(investeeProfile).parse(data);
}

export async function getInvestee(id: string): Promise<Investee | null> {
  if (!z.guid().safeParse(id).success) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.from("organizations").select(PROFILE_COLUMNS).eq("id", id).eq("type", "investee").maybeSingle();
  if (error) throw new Error(`Could not load the investee: ${error.message}`);
  return data && investeeProfile.parse(data);
}
