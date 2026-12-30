/**
 * Kurze Stadtteil-Liste als Startpunkt für die Entfernung (Plan 0004, E4).
 *
 * Quelle: OpenStreetMap, `place=suburb|quarter`-Punkte in der Stadtgrenze Nürnberg,
 * Overpass-Abfrage vom 2026-10-04, auf 3 Nachkommastellen gerundet. „Altstadt“ und „Südstadt“
 * führt OSM nicht als Ortsteil-Punkt; dort stehen Hauptmarkt bzw. Aufseßplatz.
 * Daten © OpenStreetMap-Mitwirkende, ODbL (https://www.openstreetmap.org/copyright).
 *
 * Abfrage zum Nachprüfen (der Server braucht einen User-Agent, sonst 406):
 *
 *   [out:json][timeout:60];
 *   rel["boundary"="administrative"]["name"="Nürnberg"]["admin_level"="6"];map_to_area->.a;
 *   node["place"~"suburb|quarter"](area.a);
 *   out;
 *
 * Fürth (Plan 0036, E6): `place=suburb`-Punkte in der Stadtgrenze Fürth (OSM-Relation 62374), Overpass-Abfrage vom
 * 2026-10-12, auf 3 Nachkommastellen gerundet. Weggelassen sind die Weiler am Stadtrand (Atzenhof, Bislohe,
 * Braunsbach, Flexdorf, Herboldshof, Kronach, Mannhof, Ritzmannshof, Steinach). Allgemeine Namen tragen „(Fürth)“,
 * denn Namen sind über alle Regionen eindeutig („Wegzeit ab …“). Ein Stadtteil ohne Zugangshalt in 800 m fällt aus der
 * Liste, sein Punkt wird nie verschoben (`build-data.ts` prüft das).
 *
 *   [out:json][timeout:60];
 *   area(3600062374)->.a;
 *   node["place"="suburb"](area.a);
 *   out;
 *
 * Düsseldorf (Plan 0039, E13): alle 49 `place=suburb`-Punkte in der Stadtgrenze Düsseldorf (OSM-Relation 62539),
 * Overpass-Abfrage vom 2026-10-18, auf 3 Nachkommastellen gerundet. Hubbelrath, einer der 50 amtlichen Stadtteile,
 * führt OSM nicht als Punkt, sondern als Fläche (`way` 24813296, `place=suburb`); dort steht deren Mittelpunkt
 * (`out center`). Allgemeine oder anderswo bekannte Namen tragen „(Düsseldorf)“: Altstadt, Stadtmitte, Hafen, Hamm.
 *
 *   [out:json][timeout:60];
 *   area(3600062539)->.a;
 *   node["place"="suburb"](area.a);
 *   out;
 *
 * Oldenburg (Plan 0084): `place=suburb`-Punkte in der Stadtgrenze (OSM-Relation 62409), Overpass-Abfrage vom
 * 2026-12-29 (overpass.private.coffee), auf 3 Nachkommastellen gerundet. Zwei allgemeine Namen tragen „(Oldenburg)“.
 *
 *   [out:json][timeout:60];
 *   area(3600062409)->.a;
 *   node["place"="suburb"](area.a);
 *   out;
 *
 * Potsdam (Plan 0088): `place=suburb`-Punkte und die `place=village`-Punkte der eingemeindeten Ortsteile (Golm, Fahrland,
 * Groß Glienicke …) in der Stadtgrenze (OSM-Relation 62369), Stand 2026-12-30, auf 3 Nachkommastellen gerundet.
 * „Waldsiedlung“ ist ein allgemeiner Name und trägt „(Potsdam)“.
 *
 *   [out:json][timeout:60];
 *   area(3600062369)->.a;
 *   node["place"~"^(suburb|village)$"](area.a);
 *   out;
 *
 * Die IDs sind fest: Sie stehen im localStorage (`zwergenplan.entfernung-ab`) und werden nie aus
 * dem Namen abgeleitet; Fürther mit Präfix `fuerth-`, Düsseldorfer mit `duesseldorf-`, Oldenburger mit `oldenburg-`, Potsdamer mit `potsdam-` (Umlaute als ae/oe/ue). Reihenfolge je Region: alphabetisch nach Name, deutsche
 * Sortierung. Die Gruppen für die Auswahl bildet `district-groups.ts`.
 */
import { type GeoPoint, haversineMeters } from "./geo.ts";
import { distanceText } from "./reach.ts";
import { type NetworkId, networkOf, REGION_IDS, type RegionId } from "./regions.ts";

export interface District {
  id: string;
  name: string;
  point: GeoPoint;
}

const NUERNBERG: readonly District[] = [
  { id: "altenfurt", name: "Altenfurt", point: { lat: 49.408, lon: 11.167 } },
  { id: "altstadt", name: "Altstadt", point: { lat: 49.454, lon: 11.077 } },
  { id: "buch", name: "Buch", point: { lat: 49.497, lon: 11.045 } },
  { id: "buchenbuehl", name: "Buchenbühl", point: { lat: 49.503, lon: 11.111 } },
  { id: "eberhardshof", name: "Eberhardshof", point: { lat: 49.458, lon: 11.029 } },
  { id: "eibach", name: "Eibach", point: { lat: 49.403, lon: 11.035 } },
  { id: "erlenstegen", name: "Erlenstegen", point: { lat: 49.473, lon: 11.133 } },
  { id: "fischbach", name: "Fischbach", point: { lat: 49.42, lon: 11.188 } },
  { id: "galgenhof", name: "Galgenhof", point: { lat: 49.443, lon: 11.085 } },
  { id: "gartenstadt", name: "Gartenstadt", point: { lat: 49.415, lon: 11.078 } },
  { id: "gibitzenhof", name: "Gibitzenhof", point: { lat: 49.43, lon: 11.066 } },
  { id: "gleisshammer", name: "Gleißhammer", point: { lat: 49.442, lon: 11.107 } },
  { id: "gostenhof", name: "Gostenhof", point: { lat: 49.448, lon: 11.058 } },
  { id: "grossreuth", name: "Großreuth h. d. Veste", point: { lat: 49.475, lon: 11.083 } },
  { id: "hasenbuck", name: "Hasenbuck", point: { lat: 49.426, lon: 11.091 } },
  { id: "katzwang", name: "Katzwang", point: { lat: 49.35, lon: 11.059 } },
  { id: "langwasser", name: "Langwasser", point: { lat: 49.407, lon: 11.13 } },
  { id: "laufamholz", name: "Laufamholz", point: { lat: 49.466, lon: 11.163 } },
  { id: "maxfeld", name: "Maxfeld", point: { lat: 49.465, lon: 11.091 } },
  { id: "moegeldorf", name: "Mögeldorf", point: { lat: 49.46, lon: 11.132 } },
  { id: "muggenhof", name: "Muggenhof", point: { lat: 49.464, lon: 11.025 } },
  { id: "reichelsdorf", name: "Reichelsdorf", point: { lat: 49.382, lon: 11.033 } },
  { id: "roethenbach", name: "Röthenbach b. Schweinau", point: { lat: 49.422, lon: 11.029 } },
  { id: "schoppershof", name: "Schoppershof", point: { lat: 49.466, lon: 11.102 } },
  { id: "schweinau", name: "Schweinau", point: { lat: 49.431, lon: 11.045 } },
  { id: "st-jobst", name: "St. Jobst", point: { lat: 49.465, lon: 11.119 } },
  { id: "st-johannis", name: "St. Johannis", point: { lat: 49.461, lon: 11.062 } },
  { id: "st-leonhard", name: "St. Leonhard", point: { lat: 49.44, lon: 11.051 } },
  { id: "st-peter", name: "St. Peter", point: { lat: 49.444, lon: 11.098 } },
  { id: "steinbuehl", name: "Steinbühl", point: { lat: 49.44, lon: 11.069 } },
  { id: "suedstadt", name: "Südstadt", point: { lat: 49.441, lon: 11.08 } },
  { id: "thon", name: "Thon", point: { lat: 49.479, lon: 11.061 } },
  { id: "woehrd", name: "Wöhrd", point: { lat: 49.454, lon: 11.095 } },
  { id: "zerzabelshof", name: "Zerzabelshof", point: { lat: 49.445, lon: 11.125 } },
  { id: "ziegelstein", name: "Ziegelstein", point: { lat: 49.488, lon: 11.106 } },
];

const FUERTH: readonly District[] = [
  { id: "fuerth-altstadt", name: "Altstadt (Fürth)", point: { lat: 49.48, lon: 10.987 } },
  { id: "fuerth-burgfarrnbach", name: "Burgfarrnbach", point: { lat: 49.489, lon: 10.923 } },
  { id: "fuerth-dambach", name: "Dambach", point: { lat: 49.462, lon: 10.97 } },
  { id: "fuerth-eschenau", name: "Eschenau", point: { lat: 49.46, lon: 10.96 } },
  { id: "fuerth-espan", name: "Espan", point: { lat: 49.478, lon: 11.006 } },
  { id: "fuerth-hardhoehe", name: "Hardhöhe", point: { lat: 49.481, lon: 10.956 } },
  { id: "fuerth-innenstadt", name: "Innenstadt (Fürth)", point: { lat: 49.475, lon: 10.988 } },
  { id: "fuerth-oberfuerberg", name: "Oberfürberg", point: { lat: 49.471, lon: 10.94 } },
  { id: "fuerth-poppenreuth", name: "Poppenreuth", point: { lat: 49.481, lon: 11.012 } },
  { id: "fuerth-ronhof", name: "Ronhof", point: { lat: 49.491, lon: 11.002 } },
  { id: "fuerth-sack", name: "Sack", point: { lat: 49.502, lon: 11.013 } },
  { id: "fuerth-schwand", name: "Schwand", point: { lat: 49.485, lon: 10.972 } },
  { id: "fuerth-stadeln", name: "Stadeln", point: { lat: 49.513, lon: 10.975 } },
  { id: "fuerth-suedstadt", name: "Südstadt (Fürth)", point: { lat: 49.463, lon: 10.996 } },
  { id: "fuerth-unterfarrnbach", name: "Unterfarrnbach", point: { lat: 49.491, lon: 10.955 } },
  { id: "fuerth-vach", name: "Vach", point: { lat: 49.527, lon: 10.967 } },
  { id: "fuerth-weikershof", name: "Weikershof", point: { lat: 49.445, lon: 10.988 } },
  { id: "fuerth-westvorstadt", name: "Westvorstadt (Fürth)", point: { lat: 49.47, lon: 10.968 } },
];

const DUESSELDORF: readonly District[] = [
  { id: "duesseldorf-altstadt", name: "Altstadt (Düsseldorf)", point: { lat: 51.226, lon: 6.774 } },
  { id: "duesseldorf-angermund", name: "Angermund", point: { lat: 51.329, lon: 6.781 } },
  { id: "duesseldorf-benrath", name: "Benrath", point: { lat: 51.163, lon: 6.873 } },
  { id: "duesseldorf-bilk", name: "Bilk", point: { lat: 51.203, lon: 6.785 } },
  { id: "duesseldorf-carlstadt", name: "Carlstadt", point: { lat: 51.222, lon: 6.773 } },
  { id: "duesseldorf-derendorf", name: "Derendorf", point: { lat: 51.245, lon: 6.792 } },
  { id: "duesseldorf-duesseltal", name: "Düsseltal", point: { lat: 51.238, lon: 6.812 } },
  { id: "duesseldorf-eller", name: "Eller", point: { lat: 51.201, lon: 6.838 } },
  { id: "duesseldorf-flehe", name: "Flehe", point: { lat: 51.189, lon: 6.772 } },
  { id: "duesseldorf-flingern-nord", name: "Flingern Nord", point: { lat: 51.231, lon: 6.813 } },
  { id: "duesseldorf-flingern-sued", name: "Flingern Süd", point: { lat: 51.221, lon: 6.81 } },
  { id: "duesseldorf-friedrichstadt", name: "Friedrichstadt", point: { lat: 51.214, lon: 6.782 } },
  { id: "duesseldorf-garath", name: "Garath", point: { lat: 51.144, lon: 6.9 } },
  { id: "duesseldorf-gerresheim", name: "Gerresheim", point: { lat: 51.238, lon: 6.861 } },
  { id: "duesseldorf-golzheim", name: "Golzheim", point: { lat: 51.251, lon: 6.76 } },
  { id: "duesseldorf-grafenberg", name: "Grafenberg", point: { lat: 51.241, lon: 6.833 } },
  { id: "duesseldorf-hafen", name: "Hafen (Düsseldorf)", point: { lat: 51.217, lon: 6.734 } },
  { id: "duesseldorf-hamm", name: "Hamm (Düsseldorf)", point: { lat: 51.204, lon: 6.739 } },
  { id: "duesseldorf-hassels", name: "Hassels", point: { lat: 51.182, lon: 6.866 } },
  { id: "duesseldorf-heerdt", name: "Heerdt", point: { lat: 51.232, lon: 6.72 } },
  { id: "duesseldorf-hellerhof", name: "Hellerhof", point: { lat: 51.132, lon: 6.907 } },
  { id: "duesseldorf-himmelgeist", name: "Himmelgeist", point: { lat: 51.168, lon: 6.806 } },
  { id: "duesseldorf-holthausen", name: "Holthausen", point: { lat: 51.176, lon: 6.833 } },
  { id: "duesseldorf-hubbelrath", name: "Hubbelrath", point: { lat: 51.258, lon: 6.908 } },
  { id: "duesseldorf-itter", name: "Itter", point: { lat: 51.168, lon: 6.818 } },
  { id: "duesseldorf-kaiserswerth", name: "Kaiserswerth", point: { lat: 51.301, lon: 6.736 } },
  { id: "duesseldorf-kalkum", name: "Kalkum", point: { lat: 51.302, lon: 6.758 } },
  { id: "duesseldorf-knittkuhl", name: "Knittkuhl", point: { lat: 51.269, lon: 6.871 } },
  { id: "duesseldorf-lichtenbroich", name: "Lichtenbroich", point: { lat: 51.284, lon: 6.795 } },
  { id: "duesseldorf-lierenfeld", name: "Lierenfeld", point: { lat: 51.208, lon: 6.83 } },
  { id: "duesseldorf-lohausen", name: "Lohausen", point: { lat: 51.279, lon: 6.731 } },
  { id: "duesseldorf-loerick", name: "Lörick", point: { lat: 51.246, lon: 6.724 } },
  { id: "duesseldorf-ludenberg", name: "Ludenberg", point: { lat: 51.256, lon: 6.866 } },
  { id: "duesseldorf-moersenbroich", name: "Mörsenbroich", point: { lat: 51.253, lon: 6.812 } },
  { id: "duesseldorf-niederkassel", name: "Niederkassel", point: { lat: 51.24, lon: 6.752 } },
  { id: "duesseldorf-oberbilk", name: "Oberbilk", point: { lat: 51.214, lon: 6.802 } },
  { id: "duesseldorf-oberkassel", name: "Oberkassel", point: { lat: 51.23, lon: 6.755 } },
  { id: "duesseldorf-pempelfort", name: "Pempelfort", point: { lat: 51.24, lon: 6.78 } },
  { id: "duesseldorf-rath", name: "Rath", point: { lat: 51.264, lon: 6.82 } },
  { id: "duesseldorf-reisholz", name: "Reisholz", point: { lat: 51.178, lon: 6.858 } },
  { id: "duesseldorf-stadtmitte", name: "Stadtmitte (Düsseldorf)", point: { lat: 51.222, lon: 6.784 } },
  { id: "duesseldorf-stockum", name: "Stockum", point: { lat: 51.265, lon: 6.753 } },
  { id: "duesseldorf-unterbach", name: "Unterbach", point: { lat: 51.203, lon: 6.898 } },
  { id: "duesseldorf-unterbilk", name: "Unterbilk", point: { lat: 51.21, lon: 6.767 } },
  { id: "duesseldorf-unterrath", name: "Unterrath", point: { lat: 51.273, lon: 6.787 } },
  { id: "duesseldorf-urdenbach", name: "Urdenbach", point: { lat: 51.148, lon: 6.866 } },
  { id: "duesseldorf-vennhausen", name: "Vennhausen", point: { lat: 51.21, lon: 6.858 } },
  { id: "duesseldorf-volmerswerth", name: "Volmerswerth", point: { lat: 51.187, lon: 6.762 } },
  { id: "duesseldorf-wersten", name: "Wersten", point: { lat: 51.19, lon: 6.818 } },
  { id: "duesseldorf-wittlaer", name: "Wittlaer", point: { lat: 51.319, lon: 6.742 } },
];

const OLDENBURG: readonly District[] = [
  { id: "oldenburg-alexandersfeld", name: "Alexandersfeld", point: { lat: 53.189, lon: 8.201 } },
  { id: "oldenburg-bahnhofsviertel", name: "Bahnhofsviertel (Oldenburg)", point: { lat: 53.143, lon: 8.218 } },
  { id: "oldenburg-bloherfelde", name: "Bloherfelde", point: { lat: 53.142, lon: 8.165 } },
  { id: "oldenburg-bornhorst", name: "Bornhorst", point: { lat: 53.17, lon: 8.267 } },
  { id: "oldenburg-buemmerstede", name: "Bümmerstede", point: { lat: 53.094, lon: 8.21 } },
  { id: "oldenburg-buergeresch", name: "Bürgeresch", point: { lat: 53.152, lon: 8.223 } },
  { id: "oldenburg-buergerfelde", name: "Bürgerfelde", point: { lat: 53.168, lon: 8.205 } },
  { id: "oldenburg-dietrichsfeld", name: "Dietrichsfeld", point: { lat: 53.169, lon: 8.185 } },
  { id: "oldenburg-dobbenviertel", name: "Dobbenviertel", point: { lat: 53.141, lon: 8.201 } },
  { id: "oldenburg-donnerschwee", name: "Donnerschwee", point: { lat: 53.152, lon: 8.236 } },
  { id: "oldenburg-drielake", name: "Drielake", point: { lat: 53.137, lon: 8.243 } },
  { id: "oldenburg-drielaker-moor", name: "Drielaker-Moor", point: { lat: 53.127, lon: 8.25 } },
  { id: "oldenburg-ehnernviertel", name: "Ehnernviertel", point: { lat: 53.156, lon: 8.214 } },
  { id: "oldenburg-etzhorn", name: "Etzhorn", point: { lat: 53.186, lon: 8.239 } },
  { id: "oldenburg-eversten", name: "Eversten", point: { lat: 53.133, lon: 8.184 } },
  { id: "oldenburg-gerichtsviertel", name: "Gerichtsviertel", point: { lat: 53.135, lon: 8.217 } },
  { id: "oldenburg-haarenesch", name: "Haarenesch", point: { lat: 53.144, lon: 8.198 } },
  { id: "oldenburg-haarentor", name: "Haarentor", point: { lat: 53.146, lon: 8.188 } },
  { id: "oldenburg-innenstadt", name: "Innenstadt (Oldenburg)", point: { lat: 53.14, lon: 8.214 } },
  { id: "oldenburg-kreyenbrueck", name: "Kreyenbrück", point: { lat: 53.107, lon: 8.208 } },
  { id: "oldenburg-krusenbusch", name: "Krusenbusch", point: { lat: 53.095, lon: 8.251 } },
  { id: "oldenburg-nadorst", name: "Nadorst", point: { lat: 53.166, lon: 8.227 } },
  { id: "oldenburg-neuenwege", name: "Neuenwege", point: { lat: 53.135, lon: 8.273 } },
  { id: "oldenburg-ofenerdiek", name: "Ofenerdiek", point: { lat: 53.195, lon: 8.204 } },
  { id: "oldenburg-ohmstede", name: "Ohmstede", point: { lat: 53.167, lon: 8.247 } },
  { id: "oldenburg-osternburg", name: "Osternburg", point: { lat: 53.133, lon: 8.228 } },
  { id: "oldenburg-rauhehorst", name: "Rauhehorst", point: { lat: 53.164, lon: 8.19 } },
  { id: "oldenburg-tweelbaeke", name: "Tweelbäke", point: { lat: 53.118, lon: 8.262 } },
  { id: "oldenburg-wechloy", name: "Wechloy", point: { lat: 53.151, lon: 8.174 } },
  { id: "oldenburg-ziegelhof", name: "Ziegelhof", point: { lat: 53.152, lon: 8.21 } },
];

const POTSDAM: readonly District[] = [
  { id: "potsdam-auf-dem-kiewitt", name: "Auf dem Kiewitt", point: { lat: 52.395, lon: 13.041 } },
  { id: "potsdam-babelsberg-nord", name: "Babelsberg Nord", point: { lat: 52.397, lon: 13.102 } },
  { id: "potsdam-babelsberg-sued", name: "Babelsberg Süd", point: { lat: 52.387, lon: 13.103 } },
  { id: "potsdam-berliner-vorstadt", name: "Berliner Vorstadt", point: { lat: 52.412, lon: 13.079 } },
  { id: "potsdam-bornim", name: "Bornim", point: { lat: 52.424, lon: 13.007 } },
  { id: "potsdam-bornstedt", name: "Bornstedt", point: { lat: 52.409, lon: 13.03 } },
  { id: "potsdam-bornstedter-feld", name: "Bornstedter Feld", point: { lat: 52.421, lon: 13.041 } },
  { id: "potsdam-brandenburger-vorstadt", name: "Brandenburger Vorstadt", point: { lat: 52.396, lon: 13.035 } },
  { id: "potsdam-drewitz", name: "Drewitz", point: { lat: 52.364, lon: 13.127 } },
  { id: "potsdam-eiche", name: "Eiche", point: { lat: 52.407, lon: 12.994 } },
  { id: "potsdam-fahrland", name: "Fahrland", point: { lat: 52.468, lon: 13.012 } },
  { id: "potsdam-golm", name: "Golm", point: { lat: 52.407, lon: 12.968 } },
  { id: "potsdam-gross-glienicke", name: "Groß Glienicke", point: { lat: 52.467, lon: 13.105 } },
  { id: "potsdam-grube", name: "Grube", point: { lat: 52.433, lon: 12.955 } },
  {
    id: "potsdam-hauptbahnhof-und-brauhausberg-nord",
    name: "Hauptbahnhof und Brauhausberg Nord",
    point: { lat: 52.39, lon: 13.065 },
  },
  { id: "potsdam-hermannswerder", name: "Hermannswerder", point: { lat: 52.385, lon: 13.037 } },
  { id: "potsdam-historische-innenstadt", name: "Historische Innenstadt", point: { lat: 52.399, lon: 13.057 } },
  { id: "potsdam-jaegervorstadt", name: "Jägervorstadt", point: { lat: 52.406, lon: 13.048 } },
  { id: "potsdam-kartzow", name: "Kartzow", point: { lat: 52.492, lon: 12.978 } },
  { id: "potsdam-kirchsteigfeld", name: "Kirchsteigfeld", point: { lat: 52.36, lon: 13.135 } },
  { id: "potsdam-klein-glienicke", name: "Klein Glienicke", point: { lat: 52.409, lon: 13.103 } },
  { id: "potsdam-krampnitz", name: "Krampnitz", point: { lat: 52.457, lon: 13.059 } },
  { id: "potsdam-marquardt", name: "Marquardt", point: { lat: 52.458, lon: 12.967 } },
  { id: "potsdam-nauener-vorstadt", name: "Nauener Vorstadt", point: { lat: 52.414, lon: 13.062 } },
  { id: "potsdam-nedlitz", name: "Nedlitz", point: { lat: 52.438, lon: 13.036 } },
  { id: "potsdam-neu-fahrland", name: "Neu Fahrland", point: { lat: 52.446, lon: 13.045 } },
  { id: "potsdam-paaren", name: "Paaren", point: { lat: 52.486, lon: 12.935 } },
  { id: "potsdam-potsdam-west", name: "Potsdam West", point: { lat: 52.387, lon: 13.024 } },
  { id: "potsdam-sacrow", name: "Sacrow", point: { lat: 52.433, lon: 13.101 } },
  { id: "potsdam-satzkorn", name: "Satzkorn", point: { lat: 52.477, lon: 12.988 } },
  { id: "potsdam-schlaatz", name: "Schlaatz", point: { lat: 52.377, lon: 13.097 } },
  { id: "potsdam-stern", name: "Stern", point: { lat: 52.377, lon: 13.135 } },
  { id: "potsdam-teltower-vorstadt", name: "Teltower Vorstadt", point: { lat: 52.385, lon: 13.073 } },
  { id: "potsdam-templiner-vorstadt", name: "Templiner Vorstadt", point: { lat: 52.384, lon: 13.048 } },
  { id: "potsdam-uetz", name: "Uetz", point: { lat: 52.47, lon: 12.941 } },
  { id: "potsdam-waldsiedlung", name: "Waldsiedlung (Potsdam)", point: { lat: 52.484, lon: 13.126 } },
  {
    id: "potsdam-waldstadt-i-und-industriegelaende",
    name: "Waldstadt I und Industriegelände",
    point: { lat: 52.365, lon: 13.105 },
  },
  { id: "potsdam-waldstadt-ii", name: "Waldstadt II", point: { lat: 52.364, lon: 13.091 } },
  { id: "potsdam-zentrum-ost-und-nuthepark", name: "Zentrum Ost und Nuthepark", point: { lat: 52.394, lon: 13.075 } },
];

/** Stadtteile je Region; der `Record` verlangt für jede neue Region eine Liste (Plan 0036, E6) */
export const DISTRICTS_BY_REGION: Readonly<Record<RegionId, readonly District[]>> = {
  fuerth: FUERTH,
  nuernberg: NUERNBERG,
  duesseldorf: DUESSELDORF,
  oldenburg: OLDENBURG,
  potsdam: POTSDAM,
};

export const DISTRICTS: readonly District[] = REGION_IDS.flatMap((r) => DISTRICTS_BY_REGION[r]);

const BY_ID = new Map(DISTRICTS.map((d) => [d.id, d]));

export function districtById(id: string): District | undefined {
  return BY_ID.get(id);
}

/** Liegt der Stadtteil im Netz? Ein Startpunkt aus einer anderen Stadt ergäbe Wegzeiten ins Nichts */
export const isDistrictIn = (districtId: string, network: NetworkId): boolean =>
  REGION_IDS.some((r) => networkOf(r) === network && DISTRICTS_BY_REGION[r].some((d) => d.id === districtId));

/** bis hier „nächster Stadtteil: X“ ohne Entfernung; Stadtteil-Punkte liegen in der Stadt ≈ 1–2 km auseinander */
const NEAR_M = 1500;

/**
 * Ermittelter Standort in Worten (Nachtrag Plan 0035, 2026-10-11), damit ein falscher Standort auffällt. Offline aus
 * den Stadtteil-Punkten, ohne Reverse-Geocoding: Die Koordinate verlässt das Gerät nie (ADR 0017). Haltestellen
 * nennt die Wegzeit-Tabelle nicht beim Namen, darum nur der Stadtteil.
 */
export function nearestDistrictLabel(point: GeoPoint): string {
  let best = DISTRICTS[0];
  let bestM = Number.POSITIVE_INFINITY;
  for (const d of DISTRICTS) {
    const m = haversineMeters(point, d.point);
    if (m < bestM) {
      best = d;
      bestM = m;
    }
  }
  const label = `nächster Stadtteil: ${best?.name ?? ""}`;
  if (bestM <= NEAR_M) return label;
  return `${label}, ca. ${distanceText(bestM)}`;
}
