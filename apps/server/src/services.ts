import { createAuth } from "@ground/auth";
import { createDb } from "@ground/db";

import { desktopOrigins, ENV } from "./env.server";

export const db = createDb(ENV);
export const auth = createAuth(ENV, db, desktopOrigins);
