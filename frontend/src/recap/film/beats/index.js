// The film's beats by id. Each is { id, prepare?(beat, env), draw(ctx, localT, beat, prep) }:
// prepare runs once per plan (measuring, geometry); draw reads only its
// arguments (no clock, randomness, fetches or state between frames).

import cover from './cover'
import shots from './shots'
import best from './best'
import bestball from './bestball'
import birdies from './birdies'
import courses from './courses'
import map from './map'
import handicap from './handicap'
import end from './end'

export const BEATS = Object.freeze({ cover, shots, best, bestball, birdies, courses, map, handicap, end })

export default BEATS
