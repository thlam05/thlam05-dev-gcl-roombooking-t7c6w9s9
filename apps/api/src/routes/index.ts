import { Router } from "express";
import { loadSession } from "../session";
import { authRouter } from "./auth";
import { blocksRouter } from "./blocks";
import { bookingsRouter } from "./bookings";
import { calendarRouter } from "./calendar";
import { mailRouter } from "./mail";
import { meRouter, memberAdminRouter } from "./members";
import { reportsRouter } from "./reports";
import { roomsRouter } from "./rooms";
import { staffMailRouter } from "./staff-mail";
import { staffRouter } from "./staff";

export const apiRouter = Router();

apiRouter.use(loadSession);
apiRouter.use("/auth", authRouter);
apiRouter.use("/me", meRouter);
apiRouter.use("/staff/emails", staffMailRouter);
apiRouter.use("/staff", memberAdminRouter);
apiRouter.use("/rooms", roomsRouter);
apiRouter.use("/blocks", blocksRouter);
apiRouter.use("/calendar", calendarRouter);
apiRouter.use("/bookings", bookingsRouter);
apiRouter.use("/reports", reportsRouter);
apiRouter.use("/mail", mailRouter);
apiRouter.use("/staff", staffRouter);
