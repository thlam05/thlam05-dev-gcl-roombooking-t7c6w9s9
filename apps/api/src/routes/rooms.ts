import { db, rooms } from "@scaffold/db";
import { asc } from "drizzle-orm";
import { Router } from "express";

export const roomsRouter = Router();

roomsRouter.get("/", async (_req, res, next) => {
  try {
    res.json({ rooms: await db.select().from(rooms).orderBy(asc(rooms.name)) });
  } catch (err) {
    next(err);
  }
});
