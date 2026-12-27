import {
  AddWaitlistBody,
  AnnouncementBody,
  AudiencePreviewBody,
  AutoAssignBody,
  ChangeRoleBody,
  ComplaintRespondBody,
  CreateStaffBody,
  DisableStaffBody,
  DuplicateActionBody,
  EligibilityOverrideBody,
  EligibilityRunBody,
  EventBody,
  EventPatchBody,
  ForceMemberBody,
  ImportBody,
  IssueCertificatesBody,
  JudgeAssignBody,
  MentorAvailabilityBody,
  MentorNoteBody,
  MentorTracksBody,
  MealsBody,
  MoveParticipantBody,
  ProblemBody,
  RoomBody,
  RatingResponseBody,
  CheckinBody,
  FoodClaimBody,
  RewardBody,
  RewardProofBody,
  RewardStatusBody,

  RubricBody,
  ScheduleBody,
  ScoreBody,

  SlotBody,
  SubmissionSettingsBody,
  TaskBody,
  TaskUpdateBody,
  TeamRequestDecisionBody,
  TicketAssignBody,
  TicketResolveBody,
  UndoCheckinBody,
  VisibilityBody,
  VolunteerLoginBody,
  WithdrawBody,
} from "@aura/shared";

type Parser = { parse: (value: unknown) => unknown };

const rules: [RegExp, Parser][] = [
  [/^\/events\/?$/, EventBody],
  [/^\/events\/[^/?]+$/, EventPatchBody],
  [/^\/auth\/volunteer-login$/, VolunteerLoginBody],
  [/^\/staff\/?$/, CreateStaffBody],
  [/^\/staff\/[^/]+\/role$/, ChangeRoleBody],
  [/^\/staff\/[^/]+\/disable$/, DisableStaffBody],
  [/\/registrations\/import$/, ImportBody],
  [/\/duplicates\/[^/]+\/(merge|dismiss)$/, DuplicateActionBody],
  [/\/eligibility\/run$/, EligibilityRunBody],
  [/\/participants\/[^/]+\/eligibility$/, EligibilityOverrideBody],
  [/\/team-requests\/[^/]+\/decision$/, TeamRequestDecisionBody],
  [/\/teams\/[^/]+\/withdraw$/, WithdrawBody],
  [/\/teams\/[^/]+\/members$/, ForceMemberBody],
  [/\/participants\/[^/]+\/move$/, MoveParticipantBody],
  [/\/slots(?:\/[^/]+)?$/, SlotBody],
  [/\/rooms(?:\/[^/]+)?$/, RoomBody],
  [/\/waitlist$/, AddWaitlistBody],
  [/\/checkins$/, CheckinBody],
  [/\/checkins\/[^/]+\/undo$/, UndoCheckinBody],
  [/\/schedule\/preview-audience$/, AudiencePreviewBody],
  [/\/schedule$/, ScheduleBody],
  [/\/problems$/, ProblemBody],
  [/\/announcements\/preview-audience$/, AudiencePreviewBody],
  [/\/announcements$/, AnnouncementBody],
  [/\/mentors\/[^/]+\/tracks$/, MentorTracksBody],
  [/\/mentors\/[^/]+\/availability$/, MentorAvailabilityBody],
  [/\/mentor-slots\/[^/]+\/notes$/, MentorNoteBody],
  [/\/tasks$/, TaskBody],
  [/\/tasks\/[^/]+$/, TaskUpdateBody],
  [/\/tickets\/[^/]+\/assign$/, TicketAssignBody],
  [/\/tickets\/[^/]+\/resolve$/, TicketResolveBody],
  [/\/food\/config$/, MealsBody],
  [/\/food\/claim$/, FoodClaimBody],
  [/\/rubric\/[^/]+$/, RubricBody],
  [/\/judges\/[^/]+\/assignments$/, JudgeAssignBody],
  [/\/judges\/auto-assign$/, AutoAssignBody],
  [/\/submissions\/settings$/, SubmissionSettingsBody],
  [/\/scores\/[^/]+$/, ScoreBody],
  [/\/results\/visibility$/, VisibilityBody],
  [/\/certificates\/issue$/, IssueCertificatesBody],
  [/\/rewards$/, RewardBody],
  [/\/rewards\/[^/]+\/status$/, RewardStatusBody],
  [/\/rewards\/[^/]+\/proof$/, RewardProofBody],
  [/\/complaints\/[^/]+\/respond$/, ComplaintRespondBody],
  [/\/ratings\/[^/]+\/response$/, RatingResponseBody],
];

export function validateRequestBody(path: string, body: unknown): unknown {
  const route = path.split("?")[0] ?? path;
  const rule = rules.find(([pattern]) => pattern.test(route));
  if (!rule) return body;
  try {
    return rule[1].parse(body);
  } catch (cause) {
    const validation = cause as { issues?: { path: (string | number)[]; message: string }[] };
    const message = validation.issues?.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
    throw new Error(message || "Request body failed shared validation.", { cause });
  }
}
