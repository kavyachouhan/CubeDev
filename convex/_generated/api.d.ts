/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as admin from "../admin.js";
import type * as adminAlgorithms from "../adminAlgorithms.js";
import type * as adminAuth from "../adminAuth.js";
import type * as adminChallenges from "../adminChallenges.js";
import type * as adminCompetitions from "../adminCompetitions.js";
import type * as adminContact from "../adminContact.js";
import type * as adminNotifications from "../adminNotifications.js";
import type * as adminTimers from "../adminTimers.js";
import type * as algorithms from "../algorithms.js";
import type * as auth from "../auth.js";
import type * as challengeRooms from "../challengeRooms.js";
import type * as challengeStats from "../challengeStats.js";
import type * as coach from "../coach.js";
import type * as competitionSimulations from "../competitionSimulations.js";
import type * as config from "../config.js";
import type * as contactMessages from "../contactMessages.js";
import type * as crons from "../crons.js";
import type * as faq from "../faq.js";
import type * as featureLabels from "../featureLabels.js";
import type * as feedbackAnalytics from "../feedbackAnalytics.js";
import type * as feedbackForms from "../feedbackForms.js";
import type * as feedbackMigrations from "../feedbackMigrations.js";
import type * as feedbackResponses from "../feedbackResponses.js";
import type * as feedbackSubmissions from "../feedbackSubmissions.js";
import type * as feedbackValidators from "../feedbackValidators.js";
import type * as helpContent_algorithmTrainer from "../helpContent/algorithmTrainer.js";
import type * as helpMigrations from "../helpMigrations.js";
import type * as http from "../http.js";
import type * as identifierResolver from "../identifierResolver.js";
import type * as jwksNode from "../jwksNode.js";
import type * as pushNodeActions from "../pushNodeActions.js";
import type * as pushNotifications from "../pushNotifications.js";
import type * as seedAlgorithms from "../seedAlgorithms.js";
import type * as seedCLL2x2 from "../seedCLL2x2.js";
import type * as seedCOLL from "../seedCOLL.js";
import type * as seedEG1 from "../seedEG1.js";
import type * as seedEG2 from "../seedEG2.js";
import type * as seedF2L from "../seedF2L.js";
import type * as seedFAQ from "../seedFAQ.js";
import type * as seedOLL from "../seedOLL.js";
import type * as seedZBLL from "../seedZBLL.js";
import type * as trainer from "../trainer.js";
import type * as trainerMigrations from "../trainerMigrations.js";
import type * as trainerModel from "../trainerModel.js";
import type * as trainerValidators from "../trainerValidators.js";
import type * as trainerViews from "../trainerViews.js";
import type * as updateZBLL from "../updateZBLL.js";
import type * as userProjection from "../userProjection.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  admin: typeof admin;
  adminAlgorithms: typeof adminAlgorithms;
  adminAuth: typeof adminAuth;
  adminChallenges: typeof adminChallenges;
  adminCompetitions: typeof adminCompetitions;
  adminContact: typeof adminContact;
  adminNotifications: typeof adminNotifications;
  adminTimers: typeof adminTimers;
  algorithms: typeof algorithms;
  auth: typeof auth;
  challengeRooms: typeof challengeRooms;
  challengeStats: typeof challengeStats;
  coach: typeof coach;
  competitionSimulations: typeof competitionSimulations;
  config: typeof config;
  contactMessages: typeof contactMessages;
  crons: typeof crons;
  faq: typeof faq;
  featureLabels: typeof featureLabels;
  feedbackAnalytics: typeof feedbackAnalytics;
  feedbackForms: typeof feedbackForms;
  feedbackMigrations: typeof feedbackMigrations;
  feedbackResponses: typeof feedbackResponses;
  feedbackSubmissions: typeof feedbackSubmissions;
  feedbackValidators: typeof feedbackValidators;
  "helpContent/algorithmTrainer": typeof helpContent_algorithmTrainer;
  helpMigrations: typeof helpMigrations;
  http: typeof http;
  identifierResolver: typeof identifierResolver;
  jwksNode: typeof jwksNode;
  pushNodeActions: typeof pushNodeActions;
  pushNotifications: typeof pushNotifications;
  seedAlgorithms: typeof seedAlgorithms;
  seedCLL2x2: typeof seedCLL2x2;
  seedCOLL: typeof seedCOLL;
  seedEG1: typeof seedEG1;
  seedEG2: typeof seedEG2;
  seedF2L: typeof seedF2L;
  seedFAQ: typeof seedFAQ;
  seedOLL: typeof seedOLL;
  seedZBLL: typeof seedZBLL;
  trainer: typeof trainer;
  trainerMigrations: typeof trainerMigrations;
  trainerModel: typeof trainerModel;
  trainerValidators: typeof trainerValidators;
  trainerViews: typeof trainerViews;
  updateZBLL: typeof updateZBLL;
  userProjection: typeof userProjection;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
