import type { Level, Settings } from "./types";

const lines = (text: string) => text.trim().split("\n").map((l) => l.trim()).filter(Boolean);

/** Broad enough that most letters have an obvious answer. */
export const EASY = lines(`
Things in a kitchen drawer
Pizza toppings
Things you'd pack for a beach day
Animals with four legs
Sea creatures
Things that fly
Countries
Cities anywhere in the world
Fruits and vegetables
Breakfast foods
Desserts
Drinks
Jobs
Sports
Things in a bathroom
Things in a garage
Things in a classroom
Things you'd see at an airport
Things you'd find in a forest
Things you'd see at a wedding
Musical instruments
Kinds of music
Bands and singers
Movie titles
TV shows
Cartoon characters
Famous athletes
First names
Clothes and accessories
Things with wheels
Things that need batteries
Things made of wood
Things that are round
Things that are cold
Things that are sticky
Things that make noise
Things you can climb
Things you can ride
Things in a purse or backpack
Things on a desk
Things at a birthday party
Things at a supermarket
Things you'd take camping
Board games and card games
Video games
Toys
Candy and snacks
Sandwich fillings
Ice cream flavors
Things you do on a weekend
Hobbies
School subjects
Body parts
Things in the sky
Weather words
Halloween costumes
Things you'd see at a zoo
Things you'd see on a farm
Brands
Apps and websites
Things you plug in
Things in a toolbox
Things a baby needs
Things that smell good
Things that smell bad
Things you can break
Things that are soft
Things you'd find in a hospital
Things at a playground
Holiday words
`);

/** Narrower or stranger. Expect silence, then arguing. */
export const TRICKY = lines(`
Bad things to say on a first date
Reasons to be late for work
Things you shouldn't microwave
Things you'd hide from your parents
Terrible names for a dog
Things you'd shout at a referee
Things a pirate would complain about
Things you can't buy
Things people lie about
Things you only do once
Things you'd find under a couch
Things that get better with age
Things that come in pairs
Things with teeth that aren't animals
Things that are always too expensive
Things you'd regret getting as a tattoo
Things a ghost would do for fun
Things you'd put in a time capsule
Things you say to a computer
Things that ruin a picnic
Things you'd bring to a desert island
Words you'd see on a warning sign
Excuses for not having homework
Things that can be folded
Things that spin
Things that melt
Things that have buttons
Things that come in a tube
Things you can lose but not see
Things you'd never lend to a friend
Things you'd find in a wizard's kitchen
Things that are hard to spell
Things you can do with one hand
Things in space
Things that are older than your grandparents
Fictional villains
Fictional places
Books
Historical figures
Languages
Capital cities
Rivers, lakes and seas
Dances
Dog breeds
Birds
Insects and other bugs
Trees and flowers
Spices and sauces
Cheeses, breads and pastas
Car makes and models
Fabrics and materials
Things in chemistry class
Words a lawyer would use
Words a chef would shout
Words to describe your boss
Compliments
Polite insults
Feelings
Things that go viral
Superpowers
Things you'd see in a heist movie
Things you'd find in a haunted house
Things that are illegal somewhere
Things you'd do with a million dollars
New Year's resolutions
Things people collect
Things that are better at night
Things that wake you up
Things you'd find at a yard sale
Things that need a password
`);

export const MAX_CATEGORY_LENGTH = 80;

export function parseCustom(text: string): string[] {
  const seen = new Set<string>();
  return text
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim().slice(0, MAX_CATEGORY_LENGTH))
    .filter((l) => l && !seen.has(l.toLowerCase()) && seen.add(l.toLowerCase()));
}

function builtIn(level: Level): string[] {
  return level === "easy" ? EASY : level === "tricky" ? TRICKY : [...EASY, ...TRICKY];
}

export function categoryPool(settings: Settings): string[] {
  const custom = parseCustom(settings.customText);
  if (settings.customOnly && custom.length) return custom;
  return [...new Set([...builtIn(settings.level), ...custom])];
}
