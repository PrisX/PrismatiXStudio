// Story sources that make the engine report its common problems: the corpus
// the bfd31802 tests run through the snapshot's SDK (parse, compile, and a
// project build that names labels across scenes).

export const corpusSources: readonly string[] = [
  // Syntax.
  "[bg 公園\n", "[bg name=\"公園]\n", "@「湊」 こんにちは\n", "@\n", "@ \n", "*公園　夜\nx\n", "*a b\nx\n",
  "[bg]\n", "[show]\n", "[wait]\n[wait x]\n", "[set]\n", "[input]\n", "[input var=x max=999]\n",
  "[bg 公園 bogus=1]\n", "[bg 公園 transition=fade transition=fade]\n", "@yuki[smile]\n", "[frobnicate]\n", "[bgg 公園]\n",
  // Choices.
  "[choice]\n[endchoice]\n", "[choice]\n- a -> x\n[endchoice] ; done\n*x\n", "[choice]\n- a -> x\n*x\n", "[endchoice]\n",
  "[choice]\n- a\n［endchoice］\n", "[choice]\n- C ->\n[endchoice]\n", "[choice]\n- yes -> x y\n[endchoice]\n*x\n",
  "*shop\n[choice]\n- 行く → shop if 星\n[endchoice]\n", "[choice]\n- 晴\n  好\n  － 雨\n[endchoice]\n", "［set x = 1］\n",
  "[choice]\n- A\n  *inside\n  x\n- B\n[endchoice]\n", "[choice]\n- A\n  [if x]\n  y\n- B\n[endchoice]\n",
  "[choice]\n- go -> nowhere\n[endchoice]\n", "[choice]\nhello\n- a -> x\n[endchoice]\n*x\n",
  "[choice]\n- 行く -> if if 好感度 > 3\n[endchoice]\n[end]\n*if\n[end]\n",
  // Labels and jumps.
  "*合流\nx\n*合流\ny\n", "*a\n*a\n", "[jump]\n", "[jump nowhere]\n", "*ending\n[jump endin]\n", "[call]\n", "[call nowhere]\n",
  "*ending\n[jump ending\u200b]\n", "*ending\u200b\n[jump ending]\n", "[jump scene=nope]\n", "[jump x scene=main]\n",
  // Variables.
  "[set nope = 1]\n", "[var 2nd=0]\n", "[var x=1.0]\n[set x = x + 0.5]\n", "[if 好感度 >= 3]\nx\n[endif]\n", "Text {nope}.\n",
  "[var a=0]\n[add a]\n", "[var a=0]\n[add a 1.5]\n", "[var r=0.5]\n[add r 1]\n", "[macro m]\n[var x=0]\n[endmacro]\n[m]\n",
  "[var ａ=0]\n[var a=0]\n[set a = ａ]\n",
  // Conditions and loops.
  "[elseif x > 1]\n", "[var x=0]\n[if x > 1]\n[else]\n[elseif x > 2]\n[endif]\n", "[break]\n", "[continue]\n",
  "[var L=[]]\n[var x=0]\n[if x > 0]\n[for item in L]\n[endif]\n[endfor]\n", "[var x=0]\n[while x < 3]\n[endfor]\n", "[endwhile]\n",
  "[var x=0]\n[while x < 3]\n[add x 1]\n", "[var L=[]]\n[for item in L]\n", "[var x=0]\n[if x > 0]\n[while x < 3]\n[else]\n[endwhile]\n[endif]\n",
  "[var L=[]]\n[var x=0]\n[for item in L]\n[if x > 1]\n[endfor]\n[endif]\n",
  // Lists and tables.
  "[var L=[]]\n[list.add L \"a\" \"b\"]\n", "[var L=[]]\n[list.add L, \"a\", \"b\"]\n", "[var T={}]\n[table.remove T \"k\" 3]\n",
  "[var T={}]\n[table.set T \"k\" 1 2]\n", "[var L=[]]\n[list.clear L x]\n", "[var T={}]\n[table.clear T x y]\n",
  "[var L=[]]\n[for item in L]\n[list.count L -> item]\n[endfor]\n",
  // Subroutines.
  "[local x=0]\n", "[return 1]\n", "[call shop item=sword]\n[end]\n*shop item=\"\"\n[return]\n", "[jump shop]\n[end]\n*shop\n[return]\n",
  "[call shop]\nx\n*shop\n[return]\n", "*shop\n[jump out]\n[return]\n*out\n[end]\n",
  // Text tags.
  "[w]\n", "a [u]b\n", "[choice]\n- a[w]b -> x\n[endchoice]\n*x\n", "a [nope] b\n", "a [b]b\n", "a [/b] b\n", "a [size=999]b[/size]\n",
  "a [color=red]b[/color]\n", "[ruby=はな][b]花[/b][/ruby]\n", "a [s]b\n", "a [link=x]b\n",
  // Macros and credits.
  "[endmacro]\n", "[macro greet]\nhi\n", "[endcredits]\n",
];

/** Two scenes of a project build: a label written twice, labels and option bodies the build renames. */
export const projectSources = {
  "intro.pxstory": "*合流\nA\n[choice]\n- 行く\n  [jump 合流]\n- 戻る\n[endchoice]\n*合流\nB\n[var L=[]]\n[for item in L]\n[break]\n[endfor]\n[jump scene=other]\n",
  "other.pxstory": "*合流\nC\n[jump nowhere]\n[end]\n",
};
