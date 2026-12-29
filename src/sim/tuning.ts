/** Every number that decides how the race feels. Metres, seconds, radians. */
export const T = {
  STEP: 1 / 120,
  /** Longest dt accepted by one step() call. */
  MAX_DT: 0.25,

  // --- arms ---
  /** Hand travels front to hip in this time. */
  PULL_TIME: 0.7,
  /** Recovery lasts BASE + REACH * reach. */
  RECOVER_BASE: 0.17,
  RECOVER_REACH: 0.38,
  /** Reach needed for a perfect stroke. */
  PERFECT_REACH: 0.82,
  SHORT_REACH: 0.45,
  /** Held at the hip longer than this = 'late'. */
  LATE_GRACE: 0.15,
  /** The other arm must be past this in its pull when this one catches, or they clash. */
  RHYTHM_T: 0.72,
  /** Each arm's thrust while clashing. */
  CLASH_POWER: 0.45,
  COMBO_MAX: 10,
  COMBO_BONUS: 0.01,

  /** Follow-through thrust, m/s^2 : START + GAIN * t^POW, fading out at the hip. */
  FOLLOW_START: 0.15,
  FOLLOW_GAIN: 3.3,
  FOLLOW_POW: 1.9,
  /** The follow-through only bites fully once the water is moving past: this share from rest, all of it at FLOW_SPEED. */
  FOLLOW_FROM_REST: 0.2,
  FLOW_SPEED: 1.6,
  /** Catch thrust: strong from rest, gone at CATCH_SPEED (the hand then only slips). */
  CATCH: 8,
  CATCH_END: 0.36,
  CATCH_SPEED: 1.5,

  // --- drag, deceleration = k v^2 ---
  DRAG_FORM: 0.18,
  /** Added near the surface. */
  DRAG_WAVE: 0.16,
  WAVE_TOP: 0.3,
  WAVE_BOTTOM: 0.75,
  /** Multiplies drag by 1 + PITCH_DRAG * (pitch - BEST_PITCH)^2. */
  PITCH_DRAG: 3.5,
  BEST_PITCH: -0.05,
  /** Constant slowing so a glide ends. */
  DRAG_LINEAR: 0.03,
  /** Arms work fully above ARM_TOP depth and at ARM_DEEP_POWER below ARM_BOTTOM. */
  ARM_TOP: 0.4,
  ARM_BOTTOM: 1.0,
  ARM_DEEP_POWER: 0.25,

  // --- depth and pitch ---
  TRIM: -0.05,
  PITCH_RATE: 1.7,
  PITCH_EASE: 2.3,
  PITCH_DOWN: -0.85,
  PITCH_UP: 0.6,
  /** Depth of the body centre when floating. */
  FLOAT_DEPTH: 0.14,
  BUOYANCY: 0.32,
  BUOYANCY_GAIN: 1.3,
  FLOOR_CLEARANCE: 0.3,

  // --- steering ---
  YAW_PUSH: 0.16,
  YAW_EASE: 0.8,
  YAW_MAX: 0.4,
  /** The swimmer follows the black line a little: yaw aims this much per metre off centre. */
  YAW_CENTRE: 0.05,
  LANE_MARGIN: 0.4,
  ROPE_DRAG: 1.7,
  ROPE_BUMP: 0.9,
  ROPE_EVERY: 0.8,

  // --- breathing ---
  BREATH_DEPTH: 0.45,
  BREATH_PULL_T: 0.62,
  BREATH_RECOVER_T: 0.34,
  /** The window also shuts when the arm has been parked at the hip this long. */
  BREATH_HIP: 0.2,
  GASP_TIME: 0.5,
  CHOKE_TIME: 0.65,
  GASP_DRAG: 1.05,
  BREATH_AIR_MIN: 0.2,
  BREATH_AIR_QUALITY: 0.2,
  CHOKE_AIR: 0.1,
  CHOKE_SPEED: 0.88,
  CHOKE_POWER: 0.6,
  AIR_BASE: 0.04,
  AIR_EFFORT: 0.032,
  LOW_AIR: 0.25,
  NO_AIR_POWER: 0.45,

  // --- stamina ---
  STROKE_COST: 0.0075,
  /** Extra per stroke, times (1 - reach): snatching at the water. */
  SNATCH_COST: 0.032,
  STAMINA_REST: 0.02,
  TIRED_BELOW: 0.4,
  TIRED_FOLLOW: 0.35,
  TIRED_CATCH: 1,

  // --- start ---
  COUNTDOWN_MIN: 3,
  COUNTDOWN_MAX: 4.5,
  /** After the countdown begins. */
  MARKS_AT: 0.5,
  FALSE_START_HOLD: 1,
  BLOCK_Z: -0.35,
  /** Height of the body centre above the feet. */
  STAND: 0.95,
  LEAN_RATE: 0.85,
  LEAN_RELAX: 0.12,
  LEAN_MAX: 1.05,
  LEAN_BACK: 0.35,
  IDEAL_LEAN: 0.5,
  GRAVITY: 9.81,
  DIVE_SPEED: 2.7,
  DIVE_SPEED_QUALITY: 2.0,

  /** Falling speed carried into the water per radian of lean, and how fast it dies away. */
  SINK: 0.45,
  SINK_DECAY: 2.5,

  // --- turn and finish ---
  /** Body centre to wall. A fresh W inside TURN_ZONE starts the flip. */
  TURN_ZONE: 2.2,
  TURN_IDEAL: 0.9,
  TURN_TIME: 0.75,
  TURN_TIME_BAD: 0.4,
  /** Extra seconds per metre when flipping early: the glide in. */
  TURN_TIME_FAR: 0.55,
  OPEN_TURN_TIME: 1.7,
  /** Body centre to wall when an unturned swimmer bumps into it, and at push-off. */
  WALL_GAP: 0.55,
  PUSH_SPEED: 2.3,
  PUSH_SPEED_QUALITY: 1.7,
  PUSH_DEPTH: 0.65,
  /** Body centre to wall when the outstretched hand touches at the finish. */
  TOUCH_GAP: 0.9,
  /** The race is called this long after the player finishes. */
  TIMEOUT: 12,
} as const;
