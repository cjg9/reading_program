// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {clearDictionaryCache,lookupKey,lookupWord,parseDictionary,DICTIONARY_URL} from "../src/lib/dictionary";
import {PassageReader} from "../src/components/PassageReader";
import type {ReadAloudProps} from "../src/components/ReadAloud";
import type {ExerciseContent} from "../src/lib/exercises";

let latest:ReadAloudProps;
vi.mock("../src/components/ElevenLabsReadAloud",()=>({ElevenLabsReadAloud:(props:ReadAloudProps)=>{latest=props;return <div>Narrator</div>;}}));
const chaos=[{word:"chaos",phonetic:"/ˈkeɪ.ɒs/",phonetics:[{text:"/ˈkeɪ.ɒs/",audio:""},{audio:"https://api.dictionaryapi.dev/media/pronunciations/en/chaos-uk.mp3"},{audio:"https://api.dictionaryapi.dev/media/pronunciations/en/chaos-us.mp3"}],
  meanings:[{partOfSpeech:"noun",definitions:[{definition:"A state of complete disorder.",example:"The room was in chaos."},{definition:"The unordered state of matter."},{definition:"A third sense."}]},
    {partOfSpeech:"noun",definitions:[{definition:"Merged into the first noun."}]},{partOfSpeech:"verb",definitions:[{definition:""}]}]}];
const json=(status:number,body:unknown)=>Promise.resolve(new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}}));
let fetchMock:ReturnType<typeof vi.fn>;
beforeEach(()=>{clearDictionaryCache();fetchMock=vi.fn((url:string)=>url.endsWith("/chaos")?json(200,chaos):json(404,{title:"No Definitions Found"}));vi.stubGlobal("fetch",fetchMock);});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

it("turns passage tokens into dictionary words",()=>{
  expect(lookupKey("“Chaos,”")).toBe("chaos");
  expect(lookupKey("dog’s")).toBe("dog");
  expect(lookupKey("well-trained")).toBe("well-trained");
  expect(lookupKey("I")).toBe("I");
  expect(lookupKey("1990")).toBe("");
});
it("keeps a short pronunciation and meaning summary, preferring US audio and https links",()=>{
  const entry=parseDictionary(chaos,"chaos")!;
  expect(entry.phonetic).toBe("/ˈkeɪ.ɒs/");
  expect(entry.audio).toMatch(/chaos-us\.mp3$/);
  expect(entry.meanings).toEqual([{partOfSpeech:"noun",definitions:[{definition:"A state of complete disorder.",example:"The room was in chaos."},{definition:"The unordered state of matter."}]}]);
  expect(parseDictionary([{word:"x",phonetics:[{audio:"http://insecure.example/x.mp3"}],meanings:[{partOfSpeech:"noun",definitions:[{definition:"A letter."}]}]}],"x")!.audio).toBeUndefined();
  expect(parseDictionary({title:"No Definitions Found"},"zzz")).toBeNull();
});
it("looks each word up once and reports unknown words as missing",async()=>{
  expect((await lookupWord("chaos"))?.word).toBe("chaos");
  await lookupWord("Chaos");
  expect(fetchMock).toHaveBeenCalledOnce();
  expect(fetchMock).toHaveBeenCalledWith(DICTIONARY_URL+"chaos");
  expect(await lookupWord("Zorbly")).toBeNull();
});
it("retries a lookup after a network failure",async()=>{
  fetchMock.mockRejectedValueOnce(new TypeError("offline"));
  await expect(lookupWord("chaos")).rejects.toThrow();
  expect((await lookupWord("chaos"))?.word).toBe("chaos");
});

const content:ExerciseContent={title:"Dogs",passage:"Dogs bring chaos, Rex said.",strategy:"missing",mode:"type",targetWords:[],vocabulary:{chaos:{synonym:"disorder",definition:"Complete confusion."}}};
it("speaks only the selected word and shows its pronunciation and meanings",async()=>{
  render(<PassageReader content={content} assignmentId="assignment"/>);
  fireEvent.click(screen.getByText("chaos,"));
  expect(latest.speakWord).toEqual({index:4,requestId:1});
  const card=await screen.findByRole("dialog",{name:"chaos"});
  expect(card.textContent).toContain("/ˈkeɪ.ɒs/");
  expect(card.textContent).toContain("Your teacher says: Complete confusion.");
  expect(await screen.findByText(/A state of complete disorder/)).toBeTruthy();
  expect(screen.getByRole("link",{name:/Free Dictionary API/})).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Hear it in the passage"}));
  expect(latest.speakWord).toEqual({index:4,requestId:2});
  fireEvent.click(screen.getByText("Rex"));
  expect(await screen.findByText(/doesn’t have “rex”/)).toBeTruthy();
  fireEvent.keyDown(window,{key:"Escape"});
  expect(screen.queryByRole("dialog")).toBeNull();
});
