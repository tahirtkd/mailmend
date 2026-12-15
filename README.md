---
license: apache-2.0
base_model: google/flan-t5-base
language: en
tags:
  - text2text-generation
  - email
  - writing-assistant
---

# MailMend: rough drafts in, professional emails out

MailMend is a small model that turns quick, rough email drafts (short forms, missing punctuation, a blunt tone, English or Hinglish) into clear, polite, professional English emails.

Many people, especially first-time professionals and non-native English speakers, know *what* they want to say but lose time making it sound right. MailMend does that step in one go.

**Example**

Draft: `where is the invoice?? need today`

```
Hi,

Could you please share the invoice? I need it today, so receiving it soon would be a great help.

Thanks in advance,
[Your Name]
```

## How it was built

1. **Dataset.** 698 draft → rewrite pairs across 14 everyday workplace situations: leave requests, deadline extensions, meeting requests, follow-ups, payment reminders, payment delays, apologies, status updates, information requests, polite declines, thank-you notes, customer complaints, rescheduling and issue reports. The drafts imitate how people really type, in English and Hinglish. Each rewrite uses only the facts in its draft: no invented names or details, `Hi,` when no recipient is named, and a `[Your Name]` placeholder for the sender.
2. **Honest test split.** For every situation, one way of phrasing the draft is kept out of training entirely. The 89 test rows use only those unseen phrasings, so the score measures generalisation, not memorisation.
3. **Model.** `google/flan-t5-base`, fine-tuned for 6 epochs with the input prefix `Rewrite this email to be clear and professional: `.
4. **Release.** Model on Hugging Face, dataset on Kaggle, code on GitHub.

## Use it

```python
from transformers import AutoTokenizer, AutoModelForSeq2SeqLM

repo = "tahirtkd/mailmend-flan-t5-base"
tok = AutoTokenizer.from_pretrained(repo)
model = AutoModelForSeq2SeqLM.from_pretrained(repo)

draft = "where is the invoice?? need today"
ids = tok("Rewrite this email to be clear and professional: " + draft, return_tensors="pt").input_ids
print(tok.decode(model.generate(ids, max_new_tokens=256, num_beams=4)[0], skip_special_tokens=True))
```

## Files

- `data/make_dataset.js`: builds the dataset (`node data/make_dataset.js`)
- `data/emails_train.csv`, `data/emails_test.csv`: train and test splits
- `train_kaggle.py`: fine-tuning, evaluation and upload script (Kaggle GPU)

## Limitations

- Output is English only; input can be English or simple Hinglish. Focused on short workplace emails.
- The dataset is template-based, so situations outside the 14 categories may get a generic rewrite.
- Always read the output before sending: the model can drop or alter details.
