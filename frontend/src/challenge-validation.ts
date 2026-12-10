import { categories } from './challenge-options'
import type { Category } from './types'

export const photoTypes = ['image/png','image/jpeg','image/webp','image/gif']
export const audioTypes = ['audio/wav','audio/x-wav','audio/wave','audio/webm','audio/ogg','audio/mpeg','audio/mp4','audio/x-m4a']

export interface ChallengeFields { title: string; description: string; district: string; affectedPeople: string; latitude: string; longitude: string; category: string }
export interface ChallengeError { field: keyof ChallengeFields | 'photo' | 'audio'; message: string }
export function validateChallenge(fields: ChallengeFields, photo?: File, audio?: File) {
  const errors: ChallengeError[] = []
  for (const key of ['title', 'description', 'district'] as const) {
    if (!fields[key].trim()) errors.push({field:key, message:`${key} is required.`})
    if (fields[key].length > (key === 'description' ? 10000 : 255)) errors.push({field:key, message:`${key} must be at most ${key === 'description' ? 10000 : 255} characters.`})
  }
  if (fields.title.trim().length + 1 + fields.description.trim().length > 10000) errors.push({field:'description', message:'Title and description together must be at most 10000 characters.'})
  for (const [key, limit] of [['latitude', 90], ['longitude', 180]] as const) {
    if (!fields[key].trim() || !Number.isFinite(Number(fields[key])) || Math.abs(Number(fields[key])) > limit) errors.push({field:key, message:`${key} must be between -${limit} and ${limit}.`})
  }
  const people = Number(fields.affectedPeople)
  if (!fields.affectedPeople.trim() || !Number.isInteger(people) || people < 1 || people > 2147483647) errors.push({field:'affectedPeople', message:'Affected people must be a whole number between 1 and 2147483647.'})
  if (fields.category && !categories.includes(fields.category as Category)) errors.push({field:'category', message:'Choose a valid category.'})
  for (const [label, file] of [['Photo', photo], ['Audio', audio]] as const) {
    if (file && file.size > 1048576) errors.push({field:label === 'Photo' ? 'photo' : 'audio', message:`${label} must be at most 1 MiB (the API's default upload limit).`})
  }
  if (photo && (!photo.size || !photoTypes.includes(photo.type.split(';')[0]))) errors.push({field:'photo', message:'Choose a nonempty PNG, JPEG, WebP or GIF photo.'})
  if (audio && (!audio.size || !audioTypes.includes(audio.type.split(';')[0]))) errors.push({field:'audio', message:'Choose a nonempty WAV, WebM, Ogg, MP3 or M4A audio file.'})
  return errors
}
