import {describe,expect,it} from "vitest";
import {buildChallenges,exerciseChallenges,completedChallenges,correctAnswer,challengeCorrect,effectApplies,normalizeAnswer,reconcileMarks,reconcileSentenceMarks,splitPassage,validateExercise,passageLibrary,passageSentences,practiceGames,practiceInstruction,strategies,type ExerciseContent,type Strategy} from "./exercises";
import {exercisePresets,dogPassage} from "./exercise-presets";
describe("reading games",()=>{
  it("groups presets and customized copies under their unchanged original passage",()=>{
    const originals=exercisePresets.map((p,i)=>({id:String(i),teacher_id:null,preset_key:p.key,content:p.content}));
    const copy={id:"copy",teacher_id:"teacher",preset_key:null,content:{...originals[0].content,title:"My version",passage:"Changed passage",sourcePassage:dogPassage,sourceTitle:"Dog Detectives"}};
    const library=passageLibrary([...originals,copy]);
    expect(library).toHaveLength(1);
    expect(library[0].content.passage).toBe(dogPassage);
    expect(library[0].content.title).toBe("Dog Detectives");
  });
  it("prioritizes vocabulary beyond the first forty automatically sampled words",()=>{
    const c={...exercisePresets[0].content,targetWords:[],passage:"Ordinary reading words fill this sentence. ".repeat(60)+"Attentive readers notice chaos."};
    const challenges=buildChallenges(c);
    expect(challenges).toHaveLength(40);
    expect(challenges.map(c=>c.word)).toContain("attentive");
    expect(challenges.map(c=>c.word)).toContain("chaos");
  });
  it("limits automatic picks to the requested word count",()=>{
    const c={...exercisePresets[0].content,targetWords:[],wordCount:3};
    expect(buildChallenges(c)).toHaveLength(3);
    expect(validateExercise({...c,wordCount:0})).toContain("between 1 and 40");
  });
  it("flips every word of one complete sentence in each paragraph",()=>{
    const passage='Careful readers enjoy a long story together. Dogs play!\n\nThey bring chaos. We keep watching outside.';
    const c={...exercisePresets[0].content,passage,strategy:"upside" as const,targetWords:["reading"],sentenceNumbers:[2]};
    const challenges=buildChallenges(c);
    expect(challenges.map(ch=>ch.word)).toEqual(["dogs","play","they","bring","chaos"]);
    const groups=new Set(challenges.map(ch=>ch.sentenceStart));
    expect(groups.size).toBe(2);
    expect(challenges.every(ch=>correctAnswer(splitPassage(passage)[ch.index],ch.word))).toBe(true);
    const assigned={...c,challenges:challenges.slice(1,2)};
    expect(exerciseChallenges(assigned)).toEqual(assigned.challenges);
  });
  it("uses picked sentences for sentence games and reverses backwards sentences",()=>{
    const passage='Careful readers enjoy a long story together. Dogs play!\n\nThey bring chaos. We keep watching outside.';
    const sentences=passageSentences(passage);
    const c:ExerciseContent={...exercisePresets[0].content,passage,strategy:"backwards",targetWords:[],sentenceMarks:[sentences[0].start,sentences[3].start]};
    const challenges=buildChallenges(c);
    expect(challenges.map(ch=>ch.word)).toEqual(["careful","readers","enjoy","a","long","story","together","we","keep","watching","outside"]);
    expect(challenges[0]).toMatchObject({shown:"luferac",sentenceStart:sentences[0].start,sentenceEnd:sentences[0].end});
  });
  it("keeps quoted sentence punctuation and CRLF paragraph boundaries in sentence ranges",()=>{
    const passage='The children play. "Dogs run!"\r\n\r\nBirds sing softly. They fly.';
    const tokens=splitPassage(passage);
    const sentences=passageSentences(passage);
    expect(sentences.map(s=>tokens.slice(s.start,s.end+1).join(""))).toEqual(['The children play.','"Dogs run!"','Birds sing softly.','They fly.']);
    expect(sentences.map(s=>s.paragraph)).toEqual([0,0,1,1]);
  });
  it("rejects oversized sentence games rather than flipping partial sentences",()=>{
    const content={...exercisePresets[0].content,strategy:"upside" as const,passage:Array.from({length:41},()=>"Dogs run.").join("\n\n")};
    expect(buildChallenges(content)).toHaveLength(82);
    expect(validateExercise(content)).toContain("the limit is 40");
  });
  it("uses saved challenges for assigned work and progress counts",()=>{
    const content=exercisePresets[0].content;
    const saved=buildChallenges(content).slice(0,1);
    const assigned={...content,challenges:saved};
    expect(exerciseChallenges(assigned)).toEqual(saved);
    expect(completedChallenges(assigned,{answers:{[saved[0].index]:saved[0].word},hints:[]})).toBe(1);
    expect(buildChallenges(assigned).length).toBe(10);
  });
  it("preserves passage text, paragraphs, and the ten source vocabulary targets",()=>{
    expect(splitPassage(dogPassage).join("")).toBe(dogPassage);
    expect(buildChallenges(exercisePresets[0].content).map(c=>c.word).sort()).toEqual(["chaos","illegal","torture","posture","hysterical","attentive","boyhood","panicked","ferocious","yield"].sort());
  });
  it("makes each preset usable and deterministic",()=>{
    for(const {content} of exercisePresets){expect(validateExercise(content)).toBe("");expect(buildChallenges(content).length).toBeGreaterThan(0);expect(buildChallenges(content)).toEqual(buildChallenges(content));}
  });
  it.each(["missing","endings","digraphs","blends","backwards","scramble","nonsense","punctuation"] as Strategy[])("actually changes eligible words for %s",strategy=>{
    const content={...exercisePresets[0].content,strategy,targetWords:[]};
    const challenges=buildChallenges(content);expect(challenges.length).toBeGreaterThan(0);
    // Single-letter words such as "a" cannot change when a sentence runs backwards.
    expect(challenges.filter(c=>c.word.length>1).every(c=>c.shown!==c.word)).toBe(true);
    expect(buildChallenges(content)).toEqual(challenges);
  });
  it("builds punctuation and blend puzzles from the token, not just the word",()=>{
    const content:ExerciseContent={...exercisePresets[0].content,passage:"Dogs enjoy playing together, and they bark happily. Some dogs prefer quiet naps.",strategy:"punctuation",targetWords:[],marks:[{index:6,word:"together"},{index:0,word:"dogs"}]};
    const [only]=buildChallenges(content);
    expect(buildChallenges(content)).toHaveLength(1);
    expect(only).toMatchObject({index:6,word:",",shown:"together",effect:"punctuation"});
    expect(effectApplies("punctuation","Dogs",{})).toBe(false);
    expect(effectApplies("blends","playing",{})).toBe(true);
    expect(buildChallenges({...content,strategy:"blends",marks:[{index:4,word:"playing"}]})[0].shown).toBe("__aying");
    expect(buildChallenges({...content,strategy:"digraphs",marks:[{index:12,word:"happily"}]})).toHaveLength(0);
  });
  it("applies per-word twists from studio marks and skips twists that do not fit",()=>{
    const content:ExerciseContent={...exercisePresets[0].content,targetWords:[],marks:[{index:0,word:"dogs"},{index:4,word:"been",effect:"endings"},{index:12,word:"thousands",effect:"scramble"}]};
    const challenges=buildChallenges(content);
    expect(challenges.map(c=>[c.word,c.effect])).toEqual([["dogs","missing"],["thousands","scramble"]]);
    expect(challenges[1].shown).not.toBe("thousands");
    expect([...challenges[1].shown].sort().join("")).toBe([..."thousands"].sort().join(""));
    expect(buildChallenges({...content,marks:[{index:4,word:"wrong"}]})).toHaveLength(0);
  });
  it("lets students produce synonyms and accepts alternatives, including punctuation answers",()=>{
    const chaos=splitPassage(dogPassage).findIndex(token=>token.startsWith("chaos"));
    const content:ExerciseContent={...exercisePresets[0].content,targetWords:[],strategy:"synonym",synonymMode:"produce",marks:[{index:chaos,word:"chaos"}],vocabulary:{chaos:{synonym:"disorder",definition:"Complete confusion.",accepted:["Mayhem","disorder"]}}};
    const [challenge]=buildChallenges(content);
    expect(challenge).toMatchObject({word:"disorder",shown:"chaos",accepted:["mayhem"]});
    expect(challengeCorrect(challenge,"MAYHEM ")).toBe(true);
    expect(challengeCorrect(challenge,"chaos")).toBe(false);
    expect(validateExercise({...content,vocabulary:{chaos:{synonym:"",definition:"Complete confusion."}}})).toContain("accepted synonym");
    expect(correctAnswer(" , ",",")).toBe(true);
    expect(correctAnswer(".",",")).toBe(false);
    expect(correctAnswer("","")).toBe(false);
    expect(normalizeAnswer(" Relish ","disorder")).toBe("relish");
    expect(normalizeAnswer(" ! ","!")).toBe("!");
  });
  it("uses all three effects in mixed mode and keeps indexed words stable",()=>{
    const content=exercisePresets[1].content;
    expect(new Set(buildChallenges(content).map(c=>c.effect))).toEqual(new Set(["missing","scramble","upside"]));
    for(const c of buildChallenges(content))expect(correctAnswer(splitPassage(content.passage)[c.index],c.word)).toBe(true);
  });
  it("rejects unmatched targets and missing vocabulary clues",()=>{
    expect(validateExercise({...exercisePresets[0].content,targetWords:["absentword"]})).toContain("No words match");
    expect(validateExercise({...exercisePresets[3].content,vocabulary:{}})).toContain("definition or synonym");
  });
  it("keeps titles and initials inside their sentence",()=>{
    const passage="Mr. Lee's class went to the farm on Monday. The kids fed the goats with Dr. J. Smith.\n\nThey rode home.";
    const tokens=splitPassage(passage);
    expect(passageSentences(passage).map(s=>tokens.slice(s.start,s.end+1).join(""))).toEqual(["Mr. Lee's class went to the farm on Monday.","The kids fed the goats with Dr. J. Smith.","They rode home."]);
    const automatic=buildChallenges({...exercisePresets[0].content,passage,strategy:"backwards",targetWords:[]});
    expect(automatic.some(c=>c.word==="mr"&&c.sentenceEnd===c.sentenceStart)).toBe(false);
  });
  it("skips filler words in automatic picks and only takes real endings",()=>{
    const passage="The frog sat on the green lily pad and the dragonfly watched the pond. The frog jumped and the bird landed and the wind blew.";
    const picks=buildChallenges({title:"Pond",passage,strategy:"missing",mode:"type",targetWords:[],vocabulary:{}}).map(c=>c.word);
    expect(picks.length).toBeGreaterThan(0);
    expect(picks).not.toContain("the");
    expect(picks).not.toContain("and");
    expect(effectApplies("endings","lily",{})).toBe(false);
    expect(effectApplies("endings","jumped",{})).toBe(true);
  });
  it("describes every kind of puzzle a practice uses",()=>{
    const passage="Dogs enjoy playing together, and they bark happily. Some dogs prefer quiet naps.";
    const content:ExerciseContent={title:"Mix",passage,strategy:"missing",mode:"type",targetWords:[],vocabulary:{},marks:[{index:2,word:"enjoy"},{index:6,word:"together",effect:"punctuation"}]};
    expect(practiceGames(content)).toEqual(["missing","punctuation"]);
    expect(practiceInstruction(content)).toContain("mixes 2 kinds of puzzles");
    expect(practiceInstruction({...content,marks:[{index:2,word:"enjoy"}]})).toBe(strategies.missing.instruction);
    const produce:ExerciseContent={...content,strategy:"synonym",synonymMode:"produce",marks:[{index:2,word:"enjoy"}],vocabulary:{enjoy:{synonym:"like",definition:"To take pleasure in."}}};
    expect(practiceInstruction(produce)).toContain("Type a word that means the same thing");
  });
  it("keeps studio picks attached to their words after the passage changes",()=>{
    const marks=[{index:2,word:"enjoy"},{index:6,word:"park"}];
    expect(reconcileMarks(marks,"Dogs enjoy playing in the park.")).toEqual([{index:2,word:"enjoy"},{index:10,word:"park"}]);
    expect(reconcileMarks(marks,"Happy dogs enjoy playing.")).toEqual([{index:4,word:"enjoy"}]);
    const passage="Dogs play. They run fast.\n\nBirds sing.";
    const starts=passageSentences(passage).map(s=>s.start);
    expect(reconcileSentenceMarks([starts[1],starts[2]+1,99],passage)).toEqual([starts[1],starts[2]]);
  });
});
