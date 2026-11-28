/**
 * Lista local de contraseñas comunes: **propia de este proyecto** (misma licencia que el resto del código).
 *
 * No se ha incluido una lista pública porque las más conocidas proceden de filtraciones reales y su licencia
 * o su origen plantean dudas (CLAUDE.md, regla 13: «si hay dudas, una lista corta propia»). Esta lista solo
 * recoge palabras y patrones evidentes que cualquiera probaría primero, más reglas para sus variantes
 * (mayúsculas, números o símbolos al final, sustituciones como «a»→«4» o «o»→«0», secuencias y repeticiones).
 *
 * No sustituye a la comprobación en filtraciones conocidas: que una contraseña no esté aquí no dice nada de su seguridad.
 */

const WORDS = [
  // genéricas
  "password", "passw0rd", "contrasena", "contraseña", "clave", "secreto", "acceso", "admin", "administrador", "usuario",
  "user", "login", "root", "default", "welcome", "bienvenido", "bienvenida", "letmein", "master", "changeme", "cambiame",
  "test", "prueba", "demo", "invitado", "guest", "temporal", "nueva", "nuevo", "segura", "seguro", "secret", "private",
  // afecto y frases típicas
  "teamo", "tequiero", "iloveyou", "amor", "amorcito", "miamor", "cariño", "carino", "corazon", "corazón", "princesa",
  "princess", "familia", "felicidad", "esperanza", "hola", "holahola", "adios", "gracias", "sunshine", "lovely",
  // deportes, lugares y nombres muy repetidos
  "futbol", "fútbol", "football", "baseball", "soccer", "barcelona", "barca", "madrid", "realmadrid", "atletico",
  "sevilla", "betis", "valencia", "españa", "espana", "spain", "mexico", "argentina", "maria", "jose", "juan",
  "antonio", "manuel", "carmen", "michael", "jordan", "superman", "batman", "pokemon", "starwars",
  // animales y otros clásicos
  "perro", "gato", "monkey", "dragon", "tigre", "shadow", "killer", "ninja", "mustang", "pepito", "chocolate",
  // de este servicio
  "legado", "legadodigital", "digital", "herencia", "testamento",
] as const;

const KEYBOARD_ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm", "1234567890", "qazwsxedc", "1q2w3e4r5t", "azertyuiop", "qwertzuiop"];
const SEQUENCES = ["abcdefghijklmnopqrstuvwxyz", "0123456789", ...KEYBOARD_ROWS];

const WORD_SET = new Set<string>(WORDS.map((w) => w.normalize("NFC")));

/** Deshace sustituciones habituales para comparar con la lista («P4ssw0rd» → «password»). */
function unLeet(text: string): string {
  return text.replace(/[4@]/g, "a").replace(/3/g, "e").replace(/[1!|]/g, "i").replace(/0/g, "o").replace(/[5$]/g, "s").replace(/7/g, "t");
}

/** Toda la cadena es un trozo de una secuencia (abcd, 4321, qwerty…), en un sentido u otro. */
function isSequence(text: string, minLength = 4): boolean {
  if (text.length < minLength) return false;
  for (const seq of SEQUENCES) {
    const reversed = [...seq].reverse().join("");
    if (seq.includes(text) || reversed.includes(text)) return true;
  }
  return false;
}

/** Repite un mismo bloque corto: «aaaaaa», «abcabcabc», «121212». */
function isRepetition(text: string): boolean {
  for (let size = 1; size <= 3 && size < text.length; size++) {
    const block = text.slice(0, size);
    if (block.repeat(Math.ceil(text.length / size)).slice(0, text.length) === text) return true;
  }
  return false;
}

function isCommonCore(core: string): boolean {
  if (!core) return true;
  if (WORD_SET.has(core) || WORD_SET.has(unLeet(core))) return true;
  if (isSequence(core) || isRepetition(core)) return true;
  // Una palabra de la lista repetida o seguida de una secuencia: «holahola», «amor1234», «qwerty123».
  for (const word of WORD_SET) {
    if (core.startsWith(word) || unLeet(core).startsWith(word)) {
      const rest = (core.startsWith(word) ? core : unLeet(core)).slice(word.length);
      if (!rest || rest === word || isSequence(rest) || isRepetition(rest)) return true;
    }
  }
  return false;
}

/**
 * ¿Es una contraseña muy común o un patrón obvio? Se compara en minúsculas, sin espacios y sin los números o
 * símbolos del final (años, «123», «!»), que son las variantes más habituales.
 */
export function isCommonPassword(password: string): boolean {
  const lower = password.normalize("NFC").toLowerCase().replace(/\s+/g, "");
  if (lower.length < 6) return true;
  if (isCommonCore(lower)) return true;
  const core = lower.replace(/[\d\W_]+$/u, "");
  const tail = lower.slice(core.length);
  // «Maria1985», «Barcelona2024!», «password123»: palabra común con números o símbolos al final.
  if (core !== lower && core.length >= 3 && (WORD_SET.has(core) || WORD_SET.has(unLeet(core)))) return true;
  // «abc123», «qwerty123»: secuencia con números al final.
  if (isSequence(core, 3) &&/^\d*[\W_]*$/u.test(tail)) return true;
  return false;
}

/** Número de entradas de la lista (para la documentación y las pruebas). */
export const COMMON_WORD_COUNT = WORD_SET.size;
