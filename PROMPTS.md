# AI prompts

**Tool used:** Claude (claude.ai), in one conversation. AI wrote most of the code; I directed it, tested it in my own browser against the live feed, and asked for changes when I found problems (for example the blocked map tiles).

## First prompt

Sent with the exercise brief (`exercise-details.md`) attached:

>As a business analyst of 30 years of experience create a software requirements document that is within the scope of the provided context (The assessment provided). The SRD should be understandable by a beginner software developer with no experience and new developers that will be or that just joined as part of the development team and will be able to catch up using the document . It should be detailed. Avoid being vague. Do not assume the person that will be reading the document will have any knowledge of the tech domain

## Last prompt

> * Run tests according to the software requirement documents and provide a test report as a word document
> * Use my laptop. Create the deliverables required as analysed earlier



## Prompts that changed the direction of the build

Not required, but useful context:

- "Before we continue, the map is showing an error: 403 Access blocked…" (led to the local server, `serve.js`)
- "Use the following image as a reference to improve the styling of the application in the theme of Pace…" (the Pace look and shared components)
- "Make the following improvements: readable code, meaningful names, DRY, validate inputs, handle errors, small functions… the dashboard screen is too long going down" (the refactor into shared modules and the one-screen layout)
