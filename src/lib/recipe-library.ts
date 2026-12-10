// The recipe library: one design recipe for each picture in the reference library.
// Counting recipes shows what the pictures people saved have in common, and which layouts
// they love that BLANC cannot make yet.
import fs from 'node:fs'
import path from 'node:path'
import { normaliseRecipe, RECIPE_OPTIONS, type DesignRecipe } from './design-recipe'

export type RecipeLibrary = Record<string, DesignRecipe>

const RECIPES_FILE = path.join(process.cwd(), 'src/knowledge-base/reference-library/recipes.json')
let cached: RecipeLibrary | null = null

/** Every stored recipe, checked again on load so a hand edit can never break a reader. Empty when the file is missing. */
export function loadRecipeLibrary(file = RECIPES_FILE): RecipeLibrary {
  if (cached && file === RECIPES_FILE) return cached
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    const out: RecipeLibrary = {}
    for (const [id, raw] of Object.entries(parsed?.recipes || {})) {
      const recipe = normaliseRecipe(raw)
      if (recipe) out[id] = recipe
    }
    if (file === RECIPES_FILE) cached = out
    return out
  } catch {
    return {}
  }
}

type Field = 'layout' | 'textAmount' | 'whitespace' | 'device'
  | 'headline.weight' | 'headline.case' | 'headline.size' | 'headline.typeface' | 'headline.align'
  | 'colour.background' | 'colour.palette' | 'colour.accent' | 'colour.contrast'
  | 'image.role' | 'image.subject' | 'image.treatment' | 'image.textOnImage'

export const RECIPE_FIELDS: Field[] = [
  'layout', 'headline.weight', 'headline.case', 'headline.size', 'headline.typeface', 'headline.align', 'textAmount',
  'colour.background', 'colour.palette', 'colour.accent', 'colour.contrast', 'whitespace',
  'image.role', 'image.subject', 'image.treatment', 'image.textOnImage', 'device',
]

export function recipeValue(recipe: DesignRecipe, field: Field): string {
  const [a, b] = field.split('.')
  const top = (recipe as unknown as Record<string, unknown>)[a]
  return String(b ? (top as Record<string, unknown> | undefined)?.[b] : top)
}

/** How often each value shows up, for every field, largest first. */
export function recipeCounts(recipes: DesignRecipe[]): Record<Field, [string, number][]> {
  const out = {} as Record<Field, [string, number][]>
  for (const field of RECIPE_FIELDS) {
    const tally = new Map<string, number>()
    for (const recipe of recipes) {
      const value = recipeValue(recipe, field)
      tally.set(value, (tally.get(value) || 0) + 1)
    }
    out[field] = [...tally.entries()].sort((x, y) => y[1] - x[1])
  }
  return out
}

/** Layouts in the pictures that none of ours matches, most common first. */
export function layoutGaps(recipes: DesignRecipe[]): [string, number][] {
  const tally = new Map<string, number>()
  for (const recipe of recipes) {
    if (recipe.layout !== 'other') continue
    const name = recipe.layoutGap || 'unnamed'
    tally.set(name, (tally.get(name) || 0) + 1)
  }
  return [...tally.entries()].sort((x, y) => y[1] - x[1])
}

/** Our layouts no saved picture uses: fine to keep, but nothing in the library teaches them. */
export function unusedLayouts(recipes: DesignRecipe[]): string[] {
  const used = new Set(recipes.map(recipe => recipe.layout))
  return RECIPE_OPTIONS.layout.filter(layout => layout !== 'other' && !used.has(layout))
}

/** Recipes that match every given value, e.g. { 'image.role': 'none', 'headline.weight': 'heavy' }. */
export function findRecipes(library: RecipeLibrary, match: Partial<Record<Field, string>>): [string, DesignRecipe][] {
  const wanted = Object.entries(match) as [Field, string][]
  return Object.entries(library).filter(([, recipe]) => wanted.every(([field, value]) => recipeValue(recipe, field) === value))
}
