import { Router } from "express";
import { loadSession } from "../session";
import { authRouter } from "./auth";
import { blocksRouter } from "./blocks";
import { bookingsRouter } from "./bookings";
import { calendarRouter } from "./calendar";
import { mailRouter } from "./mail";
import { membersRouter } from "./members";
import { reportsRouter } from "./reports";
import { roomsRouter } from "./rooms";
import { staffRouter } from "./staff";

export const apiRouter = Router();

apiRouter.use(loadSession);
apiRouter.use("/auth", authRouter);
apiRouter.use("/members", membersRouter);
apiRouter.use("/rooms", roomsRouter);
apiRouter.use("/blocks", blocksRouter);
apiRouter.use("/calendar", calendarRouter);
apiRouter.use("/bookings", bookingsRouter);
apiRouter.use("/reports", reportsRouter);
apiRouter.use("/mail", mailRouter);
apiRouter.use("/staff", staffRouter);
