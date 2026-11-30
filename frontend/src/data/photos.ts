import childcareDrawing from "../assets/photos/childcare-teacher-drawing.jpg";
import childcareToyCars from "../assets/photos/childcare-toy-cars-carpet.jpg";
import homeBlocks from "../assets/photos/home-teacher-blocks.jpg";
import seniorWalker from "../assets/photos/senior-care-caregiver-walker.jpg";
import seniorScrubs from "../assets/photos/senior-care-scrubs-chat.jpg";
import disabilityThreeWomen from "../assets/photos/disability-support-three-women.jpg";
import disabilityProsthetic from "../assets/photos/disability-support-prosthetic-walk.jpg";

export interface OrgPhoto {
  src: string;
  alt: string;
  credit: string;
  creditUrl: string;
}

export const photos: Record<
  "home" | "childcare" | "childcareDay" | "seniorCare" | "seniorCareDay" | "disability" | "disabilityDay",
  OrgPhoto
> = {
  home: {
    src: homeBlocks,
    alt: "A teacher sitting on the floor of a bright classroom shows a colourful block to young children",
    credit: "AMONWAT DUMKRUT",
    creditUrl: "https://unsplash.com/photos/teacher-shows-colorful-blocks-to-young-children-sQcFcFImSg8",
  },
  childcare: {
    src: childcareDrawing,
    alt: "A teacher in a bright blue dress guides young children who are drawing together at a table",
    credit: "Rewired Digital",
    creditUrl: "https://unsplash.com/photos/teacher-guiding-children-drawing-at-a-table-kPkRpy6pIIg",
  },
  childcareDay: {
    src: childcareToyCars,
    alt: "Toy cars on a road-map play mat in sharp focus, with young children playing in the soft-focus background",
    credit: "BBC Creative",
    creditUrl: "https://unsplash.com/photos/a-group-of-children-playing-with-toys-on-the-floor-1w20Cysy1cg",
  },
  seniorCare: {
    src: seniorWalker,
    alt: "A caregiver holds hands with a smiling older woman who uses a walker, sharing a laugh in a day room",
    credit: "Age Cymru",
    creditUrl: "https://unsplash.com/photos/caregiver-assists-elderly-woman-with-walker-2obyM4zYt3Y",
  },
  seniorCareDay: {
    src: seniorScrubs,
    alt: "A caregiver in green scrubs leans in to talk with an older resident who is seated with their back to the camera",
    credit: "Age Cymru",
    creditUrl: "https://unsplash.com/photos/woman-in-scrubs-talking-to-senior-qW3DLnehg9w",
  },
  disability: {
    src: disabilityThreeWomen,
    alt: "Three women hug and smile together in front of a red wall",
    credit: "Brooke Balentine",
    creditUrl: "https://unsplash.com/photos/three-smiling-women-stand-against-a-red-background-nlNCPBIjkrk",
  },
  disabilityDay: {
    src: disabilityProsthetic,
    alt: "A person with a prosthetic leg walks with crutches among a crowd at an outdoor event",
    credit: "Vladyslav Tobolenko",
    creditUrl: "https://unsplash.com/photos/person-with-prosthetic-leg-walking-with-crutches-lw39yeycynE",
  },
};
