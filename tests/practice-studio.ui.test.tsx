// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,within} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import {PracticeStudio} from "../src/components/PracticeStudio";
import {buildChallenges,type ExerciseContent} from "../src/lib/exercises";

afterEach(cleanup);
const passage="Dogs enjoy playing together in the park. They chase bright balls, and they bark happily!\n\nSome dogs prefer quiet naps. Others never stop running.";
const blank:ExerciseContent={title:"",passage:"",strategy:"missing",mode:"type",targetWords:[],vocabulary:{}};
const draft:ExerciseContent={...blank,title:"Park dogs",passage};
function setup(initial:ExerciseContent,mode:"create"|"edit"|"customize"="customize"){
  const onSave=vi.fn(),onPreview=vi.fn(),onCancel=vi.fn();
  render(<PracticeStudio initial={initial} mode={mode} library={[]} busy={false} error="" onSave={onSave} onPreview={onPreview} onCancel={onCancel}/>);
  return {onSave,onPreview,onCancel};
}

it("moves from the passage phase to gamify only once the passage is valid, with the problem beside the button",()=>{
  setup(blank,"create");
  expect(screen.getByRole("heading",{name:"Your passage"})).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Next: Gamify →"}));
  expect(screen.getByRole("alert").textContent).toContain("title");
  fireEvent.change(screen.getByLabelText("Title",{exact:true}),{target:{value:"Park dogs"}});
  fireEvent.click(screen.getByRole("button",{name:"Next: Gamify →"}));
  expect(screen.getByRole("alert").textContent).toContain("passage between 40");
  fireEvent.change(screen.getByLabelText("Reading passage"),{target:{value:passage}});
  fireEvent.click(screen.getByRole("button",{name:"Next: Gamify →"}));
  expect(screen.getByRole("heading",{name:"Click words to make them puzzle words"})).toBeTruthy();
  expect(screen.getByRole("button",{name:"Save practice"})).toBeTruthy();
});

it("lets a teacher pick words by clicking them, give one its own twist, add details, and save marks",()=>{
  const {onSave}=setup(draft);
  const canvas=screen.getByRole("region",{name:/Click words to make them puzzle words/});
  const auto=within(canvas).getAllByRole("button",{pressed:true});
  expect(auto.length).toBeGreaterThan(0);
  expect(within(canvas).getByRole("button",{name:/^bright/}).getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(within(canvas).getByRole("button",{name:/^bright/}));
  expect(within(canvas).getByRole("button",{name:/^bright, puzzle word/})).toBeTruthy();
  expect(within(canvas).getAllByRole("button",{pressed:true})).toHaveLength(auto.length+1);
  expect(screen.getByRole("heading",{name:"“bright”"})).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Twist for this word"),{target:{value:"scramble"}});
  expect(within(canvas).getByRole("button",{name:/^bright, puzzle word \(Mixed-up letters\)/})).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Definition"),{target:{value:"Full of light."}});
  // Typing keeps commas and spaces in the box while the list is saved.
  const accepted=screen.getByLabelText("Other accepted synonyms") as HTMLInputElement;
  fireEvent.change(accepted,{target:{value:"shiny,"}});
  expect(accepted.value).toBe("shiny,");
  fireEvent.change(accepted,{target:{value:"shiny, very light"}});
  expect(accepted.value).toBe("shiny, very light");
  fireEvent.click(screen.getByRole("button",{name:"Save practice"}));
  expect(onSave).toHaveBeenCalledOnce();
  const saved=onSave.mock.calls[0][0] as ExerciseContent;
  expect(saved.marks?.some(mark=>mark.word==="bright"&&mark.effect==="scramble")).toBe(true);
  expect(saved.vocabulary.bright).toEqual({synonym:"",definition:"Full of light.",accepted:["shiny","very light"]});
  const bright=buildChallenges(saved).find(c=>c.word==="bright");
  expect(bright?.effect).toBe("scramble");
  expect(bright?.shown).not.toBe("bright");
  expect(saved.challenges).toBeUndefined();
});

it("removes a pick without falling back to automatic words and blocks saving an empty hand-picked set",()=>{
  const {onSave}=setup({...draft,marks:[{index:2,word:"enjoy"}]});
  const canvas=screen.getByRole("region",{name:/Click words/});
  expect(within(canvas).getAllByRole("button",{pressed:true})).toHaveLength(1);
  fireEvent.click(within(canvas).getByRole("button",{name:/^enjoy/}));
  fireEvent.click(screen.getByRole("button",{name:"Remove from puzzle"}));
  expect(within(canvas).queryAllByRole("button",{pressed:true})).toHaveLength(0);
  fireEvent.click(screen.getByRole("button",{name:"Save practice"}));
  expect(onSave).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toContain("Pick at least one word");
  fireEvent.click(screen.getByRole("button",{name:"Back to automatic picks"}));
  expect(within(canvas).getAllByRole("button",{pressed:true}).length).toBeGreaterThan(0);
});

it("deselects a picked word when the teacher clicks it again",()=>{
  const {onSave}=setup({...draft,marks:[{index:2,word:"enjoy"}]});
  const canvas=screen.getByRole("region",{name:/Click words/});
  fireEvent.click(within(canvas).getByRole("button",{name:/^chase/}));
  expect(within(canvas).getByRole("button",{name:/^chase, puzzle word/})).toBeTruthy();
  fireEvent.click(within(canvas).getByRole("button",{name:/^chase/}));
  expect(within(canvas).getByRole("button",{name:/^chase/}).getAttribute("aria-pressed")).toBe("false");
  expect(screen.queryByRole("heading",{name:"“chase”"})).toBeNull();
  // A word picked earlier opens its details on the first click and is released on the second.
  fireEvent.click(within(canvas).getByRole("button",{name:/^enjoy/}));
  expect(screen.getByRole("heading",{name:"“enjoy”"})).toBeTruthy();
  expect(within(canvas).getByRole("button",{name:/^enjoy/}).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(within(canvas).getByRole("button",{name:/^enjoy/}));
  expect(within(canvas).queryAllByRole("button",{pressed:true})).toHaveLength(0);
  fireEvent.click(screen.getByRole("button",{name:"Save practice"}));
  expect(onSave).not.toHaveBeenCalled();
});

it("picks whole sentences for sentence games and limits automatic picks with the word count",()=>{
  const {onSave}=setup(draft);
  fireEvent.click(screen.getByRole("radio",{name:/Backwards sentences/}));
  const canvas=screen.getByRole("region",{name:/Click a sentence/});
  fireEvent.click(within(canvas).getByRole("button",{name:/^chase/}));
  // Clicking takes over the automatic sentences and adds this one; clicking a picked sentence releases it.
  let picked=within(canvas).getAllByRole("button",{pressed:true}).map(button=>button.textContent);
  expect(picked).toEqual(expect.arrayContaining(["They","chase","bright","balls","and","they","bark","happily"]));
  fireEvent.click(within(canvas).getByRole("button",{name:/^Dogs/}));
  fireEvent.click(within(canvas).getByRole("button",{name:/^Others/}));
  picked=within(canvas).getAllByRole("button",{pressed:true}).map(button=>button.textContent);
  expect(picked).toEqual(["They","chase","bright","balls","and","they","bark","happily"]);
  fireEvent.click(screen.getByRole("button",{name:"Save practice"}));
  const saved=onSave.mock.calls[0][0] as ExerciseContent;
  expect(saved.strategy).toBe("backwards");
  expect(saved.sentenceMarks).toEqual([14]);
  expect(buildChallenges(saved).map(c=>c.shown)).toContain("esahc");
  cleanup();
  const second=setup(draft);
  fireEvent.change(screen.getByLabelText(/Choose up to/),{target:{value:"2"}});
  const words=screen.getByRole("region",{name:/Click words/});
  expect(within(words).getAllByRole("button",{pressed:true})).toHaveLength(2);
  fireEvent.click(screen.getByRole("button",{name:"Save practice"}));
  expect((second.onSave.mock.calls[0][0] as ExerciseContent).wordCount).toBe(2);
});

it("requires a definition and accepted synonym for the think-of-a-synonym mode",()=>{
  const {onSave}=setup({...draft,strategy:"synonym",vocabulary:{chase:{synonym:"pursue",definition:"To run after something."}}});
  fireEvent.click(screen.getByRole("radio",{name:/Think of a synonym/}));
  const canvas=screen.getByRole("region",{name:/Click words/});
  fireEvent.click(within(canvas).getByRole("button",{name:/^bark/}));
  fireEvent.click(screen.getByRole("button",{name:"Save practice"}));
  expect(onSave).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toContain("bark");
  fireEvent.change(screen.getByLabelText("Definition"),{target:{value:"The sharp sound a dog makes."}});
  fireEvent.change(screen.getByLabelText("Synonym"),{target:{value:"yap"}});
  fireEvent.click(screen.getByRole("button",{name:"Save practice"}));
  const saved=onSave.mock.calls[0][0] as ExerciseContent;
  expect(saved.synonymMode).toBe("produce");
  const bark=buildChallenges(saved).find(c=>c.shown==="bark");
  expect(bark).toMatchObject({word:"yap",effect:"synonym"});
});

it("opens a word that does not fit the game without hiding a pick, and lets the teacher add it with its own twist",()=>{
  const {onSave}=setup({...draft,strategy:"endings",marks:[{index:2,word:"enjoy",effect:"scramble"}]});
  const canvas=screen.getByRole("region",{name:/Click words/});
  // "in" can never be a puzzle word: clicking it adds nothing and says why.
  fireEvent.click(within(canvas).getByRole("button",{name:/^in$/}));
  expect(within(canvas).getByRole("button",{name:/^in$/}).getAttribute("aria-pressed")).toBe("false");
  expect(screen.getByText(/cannot become a puzzle word/)).toBeTruthy();
  // "park" has no ending, so it is offered with a twist that fits it instead.
  fireEvent.click(within(canvas).getByRole("button",{name:/^park/}));
  expect(within(canvas).getByRole("button",{name:/^park/}).getAttribute("aria-pressed")).toBe("false");
  fireEvent.change(screen.getByLabelText(/does not fit Missing endings/),{target:{value:"missing"}});
  expect(within(canvas).getByRole("button",{name:/^park, puzzle word \(Disappearing words\)/})).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Save practice"}));
  expect((onSave.mock.calls[0][0] as ExerciseContent).marks).toEqual([{index:2,word:"enjoy",effect:"scramble"},{index:12,word:"park",effect:"missing"}]);
});

it("keeps picks that stop fitting after a game switch visible, removable, and out of saved practices",()=>{
  const {onSave}=setup({...draft,marks:[{index:2,word:"enjoy"},{index:4,word:"playing"}]});
  fireEvent.click(screen.getByRole("radio",{name:/Missing endings/}));
  const canvas=screen.getByRole("region",{name:/Click words/});
  expect(within(canvas).getByRole("button",{name:/^enjoy, picked but does not fit/})).toBeTruthy();
  expect(within(canvas).getByRole("button",{name:/^playing, puzzle word/})).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Save practice"}));
  expect(onSave).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toContain("enjoy");
  // A second click on the flagged word releases it, like any other pick.
  fireEvent.click(within(canvas).getByRole("button",{name:/^enjoy/}));
  fireEvent.click(within(canvas).getByRole("button",{name:/^enjoy/}));
  expect(within(canvas).getByRole("button",{name:/^enjoy/}).getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(screen.getByRole("button",{name:"Save practice"}));
  expect((onSave.mock.calls[0][0] as ExerciseContent).marks).toEqual([{index:4,word:"playing"}]);
});

it("warns when think-of-a-synonym accepts only one answer, and reports draft changes",()=>{
  const onDirtyChange=vi.fn();
  render(<PracticeStudio initial={{...draft,strategy:"synonym",synonymMode:"produce",marks:[{index:12,word:"park"}],vocabulary:{park:{synonym:"garden",definition:"A public green space."}}}} mode="edit" library={[]} busy={false} error="" onSave={vi.fn()} onPreview={vi.fn()} onCancel={vi.fn()} onDirtyChange={onDirtyChange}/>);
  expect(screen.getByText(/Only one answer counts for/)).toBeTruthy();
  expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  fireEvent.change(screen.getByLabelText("Title",{exact:true}),{target:{value:"Changed"}});
  expect(onDirtyChange).toHaveBeenLastCalledWith(true);
});
