import { z } from 'zod'

const nullableString = z.string().nullable().optional()
const nullableNumber = z.number().nullable().optional()

// LL2 2.3.0 — statut de lancement : { id, name, abbrev, description }.
// Il n'y a pas de `display_name` ; le succès se déduit de `status.id`
// (3 = Launch Successful, 4 = Launch Failure, 7 = Partial Failure,
// 9 = Payload Deployed). `abbrev`/`description` sont optionnels au schéma
// 2.3.0 : on les normalise à '' pour garder le contrat frontend inchangé.
const statusSchema = z.object({
  id: z.number().optional(),
  name: z.string(),
  abbrev: z.string().optional().default(''),
  description: z.string().optional().default(''),
})

const precisionSchema = z.object({
  id: z.number().optional(),
  name: z.string().optional().default(''),
  abbrev: z.string().optional().default(''),
  description: z.string().optional().default(''),
})

// LL2 2.3.0 — l'image est un objet `Image` (ou null en live), plus une
// string. On tolère aussi l'ancienne string et les champs partiels :
// le schéma officiel est plus strict que le live observé.
const ll2ImageSchema = z.object({
  id: z.number().optional(),
  name: nullableString,
  image_url: z.string().nullable().optional(),
  thumbnail_url: z.string().nullable().optional(),
})

const ll2ImageField = z
  .union([z.string(), ll2ImageSchema])
  .nullable()
  .optional()

const coordinateSchema = z.union([z.number(), z.string()]).nullable().optional()

export const ll2LaunchSchema = z.object({
  id: z.string(),
  url: z.string(),
  name: z.string(),
  status: statusSchema,
  last_updated: z.string(),
  net: z.string(),
  window_start: z.string().nullable(),
  window_end: z.string().nullable(),
  net_precision: precisionSchema,
  probability: nullableNumber,
  weather_concerns: nullableString,
  // 2.3.0 : `holdreason` a été supprimé de l'API. Le champ de sortie
  // `holdReason` reste exposé (toujours null) pour ne pas casser le
  // contrat frontend existant — voir normalize.ts.
  failreason: z.string().optional().default(''),
  launch_service_provider: z.object({ name: z.string() }),
  rocket: z.object({
    configuration: z.object({
      // 2.3.0 : `family: string` est remplacé par `families: [{id, name}]`.
      families: z
        .array(z.object({ id: z.number().optional(), name: z.string() }))
        .optional()
        .default([]),
      full_name: z.string(),
      variant: z.string(),
    }),
  }),
  mission: z
    .object({
      name: z.string(),
      description: nullableString,
      type: nullableString,
      orbit: z
        .object({
          name: z.string(),
          abbrev: z.string(),
        })
        .nullable()
        .optional(),
    })
    .nullable()
    .optional(),
  pad: z
    .object({
      name: z.string(),
      // 2.3.0 : latitude/longitude sont des nombres (number), plus des strings.
      latitude: coordinateSchema,
      longitude: coordinateSchema,
      location: z.object({
        name: z.string(),
        timezone_name: z.string(),
      }),
    })
    .nullable()
    .optional(),
  webcast_live: z.boolean(),
  image: ll2ImageField,
})

export const ll2LaunchesSchema = z.object({
  count: z.number(),
  results: z.array(ll2LaunchSchema),
})

// Liens média 2.3.0 (`info_urls` / `vid_urls`, snake_case — les anciens
// `infoURLs`/`vidURLs` ont disparu). Champs défensifs : en live,
// `source`/`type`/`start_time` peuvent manquer selon le type de lien.
const mediaLinkSchema = z.object({
  title: nullableString,
  description: nullableString,
  url: z.string(),
  source: z.string().optional().default(''),
  type: z.object({ name: z.string() }).nullable().optional(),
  start_time: nullableString,
})

export const ll2LaunchDetailSchema = ll2LaunchSchema.extend({
  flightclub_url: nullableString,
  updates: z
    .array(
      z.object({
        comment: z.string(),
        info_url: nullableString,
        created_on: z.string(),
      }),
    )
    .optional()
    .default([]),
  rocket: z.object({
    configuration: z.object({
      families: z
        .array(z.object({ id: z.number().optional(), name: z.string() }))
        .optional()
        .default([]),
      full_name: z.string(),
      variant: z.string(),
      description: nullableString,
      reusable: z.boolean().optional(),
      length: nullableNumber,
      diameter: nullableNumber,
      // 2.3.0 : `launch_cost` est un entier (number), plus une string.
      // On tolère la string pour les anciennes entrées de cache.
      launch_cost: z
        .union([z.number(), z.string()])
        .nullable()
        .optional(),
      leo_capacity: nullableNumber,
      gto_capacity: nullableNumber,
      total_launch_count: nullableNumber,
      successful_launches: nullableNumber,
      info_url: nullableString,
      wiki_url: nullableString,
    }),
    launcher_stage: z
      .array(
        z.object({
          type: z.string(),
          reused: z.boolean().nullable().optional(),
          launcher_flight_number: nullableNumber,
          launcher: z.object({
            serial_number: z.string(),
            details: nullableString,
          }),
          landing: z
            .object({
              attempt: z.boolean(),
              description: nullableString,
              type: z
                .object({ name: z.string(), abbrev: z.string().optional() })
                .nullable()
                .optional(),
              // 2.3.0 : `landing.location` devient `landing_location`
              // (l'objet Landing complet). `location` n'est plus émis.
              landing_location: z
                .object({ name: nullableString })
                .nullable()
                .optional(),
            })
            .nullable()
            .optional(),
        }),
      )
      .optional()
      .default([]),
  }),
  pad: z
    .object({
      name: z.string(),
      description: nullableString,
      wiki_url: nullableString,
      map_url: nullableString,
      latitude: coordinateSchema,
      longitude: coordinateSchema,
      location: z.object({
        name: z.string(),
        timezone_name: z.string(),
      }),
    })
    .nullable()
    .optional(),
  info_urls: z.array(mediaLinkSchema).optional().default([]),
  vid_urls: z.array(mediaLinkSchema).optional().default([]),
  timeline: z
    .array(
      z.object({
        type: z.object({
          abbrev: z.string(),
          description: z.string(),
        }),
        relative_time: z.string(),
      }),
    )
    .optional()
    .default([]),
})

export const ll2EventSchema = z.object({
  id: z.number(),
  url: z.string(),
  name: z.string(),
  // Présent seulement en modes normal/detailed (on force `mode=normal`
  // côté appelant) ; défensif si le mode list arrive quand même.
  last_updated: z.string().nullable().optional(),
  type: z.object({ name: z.string() }),
  description: nullableString,
  webcast_live: z.boolean(),
  location: nullableString,
  // 2.3.0 : `news_url` / `video_url` / `feature_image` sont supprimés.
  // Le contrat de sortie conserve `newsUrl`/`videoUrl`/`imageUrl`,
  // alimentés depuis `info_urls[0]` / `vid_urls[0]` / `image` (normalize.ts).
  image: ll2ImageField,
  info_urls: z.array(mediaLinkSchema).optional().default([]),
  vid_urls: z.array(mediaLinkSchema).optional().default([]),
  date: z.string(),
  date_precision: precisionSchema,
})

export const ll2EventsSchema = z.object({
  count: z.number(),
  results: z.array(ll2EventSchema),
})

// CCSDS OMM-standard general perturbations fields, shared by CelesTrak and
// Space-Track's GP API classes.
export const gpRecordSchema = z.object({
  OBJECT_NAME: z.string(),
  OBJECT_ID: z.string(),
  EPOCH: z.string(),
  // Space-Track's GP API returns numeric fields as strings (unlike
  // CelesTrak's plain JSON numbers), so these are coerced to numbers.
  MEAN_MOTION: z.coerce.number(),
  ECCENTRICITY: z.coerce.number(),
  INCLINATION: z.coerce.number(),
  RA_OF_ASC_NODE: z.coerce.number(),
  ARG_OF_PERICENTER: z.coerce.number(),
  MEAN_ANOMALY: z.coerce.number(),
  NORAD_CAT_ID: z.coerce.number(),
  REV_AT_EPOCH: z.coerce.number(),
  BSTAR: z.coerce.number(),
})

export const gpRecordsSchema = z.array(gpRecordSchema).min(1)

export type Ll2Launch = z.infer<typeof ll2LaunchSchema>
export type Ll2LaunchDetail = z.infer<typeof ll2LaunchDetailSchema>
export type Ll2Event = z.infer<typeof ll2EventSchema>
export type GpRecord = z.infer<typeof gpRecordSchema>
