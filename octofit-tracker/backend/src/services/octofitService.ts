import { Activity, Team, User, Workout } from '../models/index.js';
import mongoose from 'mongoose';

function httpError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

function isObjectId(value: unknown): value is string {
  return typeof value === 'string' && mongoose.isValidObjectId(value);
}

export async function listActivities() {
  return Activity.find().lean();
}

export async function createActivity(input: unknown) {
  if (!input || typeof input !== 'object') throw httpError(400, 'Activity data is required');
  const body = input as Record<string, unknown>;
  if (!isObjectId(body.userId) || !isObjectId(body.teamId)) {
    throw httpError(400, 'Valid userId and teamId are required');
  }
  if (typeof body.type !== 'string' || !body.type.trim()) throw httpError(400, 'Activity type is required');
  if (typeof body.minutes !== 'number' || !Number.isFinite(body.minutes) || body.minutes < 1) {
    throw httpError(400, 'Minutes must be a positive number');
  }

  const [user, team] = await Promise.all([
    User.findById(body.userId).lean(),
    Team.findById(body.teamId).lean(),
  ]);
  if (!user || !team) throw httpError(404, 'User or team not found');

  const activity = await Activity.create({
    user: body.userId,
    team: body.teamId,
    type: body.type.trim(),
    minutes: body.minutes,
    points: body.minutes,
    occurredAt: new Date(),
  });
  return activity.toObject();
}

export async function listTeams() {
  return Team.find().lean();
}

export async function createTeam(input: unknown) {
  if (!input || typeof input !== 'object') throw httpError(400, 'Team data is required');
  const body = input as Record<string, unknown>;
  if (typeof body.name !== 'string' || !body.name.trim()) throw httpError(400, 'Team name is required');
  if (typeof body.mascot !== 'string' || !body.mascot.trim()) throw httpError(400, 'Team mascot is required');

  let members: mongoose.Types.ObjectId[] = [];
  if (body.members !== undefined) {
    if (!Array.isArray(body.members) || body.members.some((member) => !isObjectId(member))) {
      throw httpError(400, 'Team members must be valid user IDs');
    }
    members = await Promise.all(body.members.map(async (member) => {
      if (!await User.exists({ _id: member })) throw httpError(404, 'Team member not found');
      return new mongoose.Types.ObjectId(member);
    }));
  }

  const team = await Team.create({ name: body.name.trim(), mascot: body.mascot.trim(), members });
  return team.toObject();
}

export async function getLeaderboard() {
  const totals = await Activity.aggregate([
    { $group: { _id: '$team', totalPoints: { $sum: '$points' } } },
  ]);
  const teams = await Team.find({ _id: { $in: totals.map((entry) => entry._id) } }).lean();
  const names = new Map(teams.map((team) => [team._id.toString(), team.name]));
  return totals
    .map((entry) => ({
      teamName: names.get(entry._id.toString()) ?? 'Unknown team',
      totalPoints: entry.totalPoints,
    }))
    .sort((left, right) => right.totalPoints - left.totalPoints)
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

export async function suggestWorkouts(userEmail: string) {
  const user = await User.findOne({ email: userEmail.toLowerCase().trim() }).lean();
  if (!user) throw httpError(404, 'User not found');

  const recentActivity = await Activity.findOne({ user: user._id }).sort({ occurredAt: -1 }).lean();
  const focus = recentActivity?.type ?? user.fitnessGoal;
  const workouts = await Workout.find().lean();
  const ranked = [...workouts].sort((left, right) => {
    const leftScore = (left.focus === focus ? 2 : 0) + (left.focus === user.fitnessGoal ? 1 : 0);
    const rightScore = (right.focus === focus ? 2 : 0) + (right.focus === user.fitnessGoal ? 1 : 0);
    return rightScore - leftScore;
  });

  return ranked.slice(0, 1).map((workout) => ({
    ...workout,
    reason: recentActivity
      ? `Recommended for your recent ${recentActivity.type} activity and ${user.fitnessGoal} goal`
      : `Recommended for your ${user.fitnessGoal} goal`,
  }));
}

export { User };
