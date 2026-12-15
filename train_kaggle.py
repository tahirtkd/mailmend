# MailMend: fine-tune FLAN-T5 to turn rough email drafts into clear, professional emails.
# Run this in a Kaggle notebook with GPU (T4) on, and the MailMend dataset added as input.
# Add your Hugging Face token in Kaggle: Add-ons -> Secrets -> name it HF_TOKEN.

# !pip install -q evaluate rouge_score

import pandas as pd
import evaluate
from datasets import Dataset
from transformers import (
    AutoTokenizer,
    AutoModelForSeq2SeqLM,
    DataCollatorForSeq2Seq,
    Seq2SeqTrainer,
    Seq2SeqTrainingArguments,
)

HF_REPO = "tahirtkd/mailmend-flan-t5-base"
BASE_MODEL = "google/flan-t5-base"
PREFIX = "Rewrite this email to be clear and professional: "

# ---- Data ----
# Same files as the Kaggle dataset; read from GitHub so the latest version is always used
DATA_URL = "https://raw.githubusercontent.com/tahirtkd/mailmend/main/data/"
train_csv, test_csv = DATA_URL + "emails_train.csv", DATA_URL + "emails_test.csv"
train_df, test_df = pd.read_csv(train_csv), pd.read_csv(test_csv)
print(len(train_df), "train rows,", len(test_df), "test rows")

tokenizer = AutoTokenizer.from_pretrained(BASE_MODEL)

def preprocess(batch):
    inputs = tokenizer([PREFIX + d for d in batch["draft"]], max_length=128, truncation=True)
    labels = tokenizer(text_target=batch["rewrite"], max_length=256, truncation=True)
    inputs["labels"] = labels["input_ids"]
    return inputs

train_ds = Dataset.from_pandas(train_df).map(preprocess, batched=True, remove_columns=list(train_df.columns))
test_ds = Dataset.from_pandas(test_df).map(preprocess, batched=True, remove_columns=list(test_df.columns))

# ---- Train ----
model = AutoModelForSeq2SeqLM.from_pretrained(BASE_MODEL)
args = Seq2SeqTrainingArguments(
    output_dir="mailmend-out",
    learning_rate=3e-4,
    per_device_train_batch_size=8,
    per_device_eval_batch_size=8,
    num_train_epochs=6,
    eval_strategy="epoch",
    save_strategy="no",
    logging_steps=25,
    predict_with_generate=False,
    report_to="none",
    fp16=False,  # T5 is unstable in fp16
)
trainer = Seq2SeqTrainer(
    model=model,
    args=args,
    train_dataset=train_ds,
    eval_dataset=test_ds,
    data_collator=DataCollatorForSeq2Seq(tokenizer, model=model),
)
trainer.train()

# ---- Evaluate (ROUGE on held-out test set) ----
def rewrite(draft):
    ids = tokenizer(PREFIX + draft, return_tensors="pt").input_ids.to(model.device)
    out = model.generate(ids, max_new_tokens=256, num_beams=4)
    return tokenizer.decode(out[0], skip_special_tokens=True)

preds = [rewrite(d) for d in test_df["draft"]]
rouge = evaluate.load("rouge").compute(predictions=preds, references=list(test_df["rewrite"]))
print("ROUGE on test set:", {k: round(v, 3) for k, v in rouge.items()})

for d in [
    "hi sir i wont come tomorrow, fever. pls manage",
    "where is the invoice?? need today",
    "sorry sir payment late hoga 2 din",
    "Rahul client dashboard late ho gaya hai, 3 din aur chahiye",
]:
    print("\nDRAFT:", d, "\nREWRITE:", rewrite(d))

# ---- Publish to Hugging Face ----
from kaggle_secrets import UserSecretsClient
from huggingface_hub import login

login(UserSecretsClient().get_secret("HF_TOKEN"))
model.push_to_hub(HF_REPO)
tokenizer.push_to_hub(HF_REPO)
print("Model published: https://huggingface.co/" + HF_REPO)
