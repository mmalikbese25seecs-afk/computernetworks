"""Results dashboard for the EE-353 maritime victim-aware streaming project."""
from pathlib import Path

import pandas as pd
import plotly.express as px
import streamlit as st


ROOT = Path(__file__).resolve().parent
RESULTS = ROOT / "results"

st.set_page_config(
    page_title="SeaLink | Maritime Search & Rescue",
    page_icon="🌊",
    layout="wide",
    initial_sidebar_state="expanded",
)


# Read an existing result. An empty table lets the page explain a missing file.
@st.cache_data
def read_csv(name: str) -> pd.DataFrame:
    path = RESULTS / name
    if not path.exists():
        return pd.DataFrame()
    return pd.read_csv(path)


# Turn a fraction like 0.75 into 75.0% for the screen.
def pct(value: float) -> str:
    return f"{value:.1%}"


# Show the saved plot and its caption together.
def show_chart(path: str, caption: str) -> None:
    image_path = RESULTS / path
    if image_path.exists():
        st.image(str(image_path), caption=caption, width="stretch")
    else:
        st.info(f"Figure not found: results/{path}")


st.title("🌊 SeaLink")
st.subheader("Victim-aware video streaming for maritime search and rescue")
st.markdown(
    "A drone sends camera frames over a weak or changing link. **ABR** compresses the whole frame "
    "based on available bandwidth. **ROI-v2** uses a YOLO scout to keep likely swimmer regions "
    "clearer, while fitting each frame inside the same byte budget."
)

summary = read_csv("s3_summary.csv")
if summary.empty:
    st.error("Stage 3 results are missing. Restore results/s3_summary.csv from the project files.")
    st.stop()

baseline = summary.loc[summary["method"] == "ABR"].iloc[0]
proposed = summary.loc[summary["method"] == "ROI-v2"].iloc[0]
recall_gain = proposed["victim_recall"] - baseline["victim_recall"]
bandwidth_saved = 1 - proposed["mean_kb_per_frame"] / baseline["mean_kb_per_frame"]

with st.sidebar:
    st.header("Project guide")
    section = st.radio(
        "Explore",
        ["Overview", "Compare methods", "Choose a bandwidth", "Network conditions", "Browser results", "Adaptive delivery", "How to demo"],
        label_visibility="collapsed",
    )
    st.divider()
    st.caption("EE-353 Computer Networks · Stage 3 experiments")
    st.caption("The Python study uses 150 frames. Browser studies use 40 pilot photos and 23 additional photos.")
    st.markdown("[Open the live Lab](https://sealink-maritime-live.vercel.app/#lab)")

if section == "Overview":
    st.markdown("### What did the final experiment find?")
    a, b, c, d = st.columns(4)
    a.metric("ABR victim recall", pct(baseline["victim_recall"]))
    b.metric("ROI-v2 victim recall", pct(proposed["victim_recall"]), f"{100 * recall_gain:+.1f} percentage points")
    c.metric("Mean frame size", f"{proposed['mean_kb_per_frame']:.1f} KB", f"{bandwidth_saved:.1%} less than ABR")
    # Each trace has 150 frames. The CSV stores the count, averaged over traces.
    d.metric("ROI-v2 frames over budget", f"{proposed['frames_over_budget']:.1f} / 150",
             f"ABR {baseline['frames_over_budget']:.1f} / 150", delta_color="off")

    st.info(
        "**Plain-language result:** with the evaluated link traces, prioritising likely swimmer "
        "regions preserved more victims and used fewer bytes per frame than content-blind ABR. "
        "These are measured experiment results, not a live run of the model in this dashboard."
    )
    show_chart("fig_s3_traces.png", "Mean over 10 bandwidth traces. Error bars show 95% confidence intervals.")

    with st.expander("What do these terms mean?"):
        st.markdown(
            "- **Victim recall:** share of labelled swimmer instances detected after compression.\n"
            "- **Byte budget:** the maximum encoded size available for one frame.\n"
            "- **ROI:** region of interest; tiles around possible victims receive more detail.\n"
            "- **Frames over budget:** encoded frames whose size exceeded the link budget."
        )

elif section == "Adaptive delivery":
    st.markdown("### When does the ground station get a result?")
    st.caption("Local WebRTC with added delay and pacing. Detection requires more time than delivery.")
    show_chart("network/timing.png", "Eight paired photos under each link profile. The clock stops when the sender gets the result.")
    st.dataframe(read_csv("network/live_summary.csv"), hide_index=True, width="stretch")
    st.markdown("### Matched compression")
    show_chart("network/codec_comparison.png", "The extra set covers four source videos absent from the browser pilot.")
    st.dataframe(read_csv("network/codec_summary.csv"), hide_index=True, width="stretch")
    st.markdown("### Simulated budgets and loss")
    show_chart("network/adaptation.png", "Illustrative seeded replay of a link change after 20 frames.")
    show_chart("network/loss_curve.png", "Independent 12 KB application chunks with preview disabled.")
    replay = read_csv("network/replay_summary.csv")
    if not replay.empty:
        profile = st.selectbox("Simulated link", replay["profile"].unique())
        st.dataframe(replay[replay["profile"] == profile], hide_index=True, width="stretch")

elif section == "Compare methods":
    st.markdown("### Results across the bandwidth traces")
    st.caption("Mean values and 95% confidence intervals from results/s3_summary.csv.")
    methods = summary[summary["method"].isin(["ABR", "ABR+scale", "ROI-v1", "ROI-v2"])].copy()
    methods["method"] = methods["method"].replace({
        "ABR": "ABR (whole-frame)",
        "ABR+scale": "ABR + downscaling",
        "ROI-v1": "ROI-v1 (earlier)",
        "ROI-v2": "ROI-v2 (proposed)",
    })
    left, right = st.columns(2)
    with left:
        fig = px.bar(
            methods, x="method", y="victim_recall", error_y="victim_recall_ci95",
            color="method", title="Victim recall (higher is better)",
            labels={"method": "Method", "victim_recall": "Victim recall"},
            color_discrete_sequence=["#2878B5", "#6C91BF", "#38A6A5", "#F28E2B"],
        )
        fig.update_yaxes(tickformat=".0%", rangemode="tozero")
        fig.update_layout(showlegend=False)
        st.plotly_chart(fig, width="stretch")
    with right:
        fig = px.bar(
            methods, x="method", y="mean_kb_per_frame", error_y="mean_kb_per_frame_ci95",
            color="method", title="Mean bytes sent per frame (lower is better)",
            labels={"method": "Method", "mean_kb_per_frame": "KB per frame"},
            color_discrete_sequence=["#2878B5", "#6C91BF", "#38A6A5", "#F28E2B"],
        )
        fig.update_layout(showlegend=False)
        st.plotly_chart(fig, width="stretch")
    st.dataframe(
        methods[["method", "victim_recall", "victim_recall_ci95", "victim_precision", "mean_kb_per_frame", "frames_over_budget"]]
        .rename(columns={"method": "Method", "victim_recall": "Recall", "victim_recall_ci95": "Recall 95% CI", "victim_precision": "Precision", "mean_kb_per_frame": "KB / frame", "frames_over_budget": "Mean over budget / 150"})
        .style.format({"Recall": "{:.1%}", "Recall 95% CI": "±{:.1%}", "Precision": "{:.1%}", "KB / frame": "{:.1f}", "Mean over budget / 150": "{:.1f}"}),
        hide_index=True,
        width="stretch",
    )
    show_chart("fig_s3_recall_vs_kb.png", "Recall versus mean encoded frame size across fixed bandwidth budgets.")

elif section == "Choose a bandwidth":
    st.markdown("### Compare methods at a selected link budget")
    sweep = read_csv("s3_budget_sweep.csv")
    if sweep.empty:
        st.warning("The budget sweep file is missing.")
    else:
        available = sorted(sweep["fraction"].unique())
        fraction = st.select_slider(
            "Budget as a fraction of a typical quality-70 JPEG frame",
            options=available,
            value=0.35 if 0.35 in available else available[len(available) // 2],
            format_func=lambda x: f"{x:.2g}×",
        )
        view = sweep[(sweep["fraction"] == fraction) & sweep["method"].isin(["ABR", "ABR+scale", "ROI-v2"])].copy()
        view["method"] = view["method"].replace({"ABR": "ABR", "ABR+scale": "ABR + scale", "ROI-v2": "ROI-v2"})
        l, r = st.columns(2)
        abr = view.loc[view["method"] == "ABR"].iloc[0]
        roi = view.loc[view["method"] == "ROI-v2"].iloc[0]
        l.metric("ROI-v2 recall", pct(roi["victim_recall"]), f"{roi['victim_recall'] - abr['victim_recall']:+.1%} vs ABR")
        r.metric("ROI-v2 average size", f"{roi['mean_kb_per_frame']:.1f} KB", f"{roi['frames_over_budget']:.0f} frames over budget")
        fig = px.bar(
            view, x="method", y="victim_recall", color="method",
            title=f"Victim recall at a {fraction:.2g}× frame budget",
            labels={"method": "Method", "victim_recall": "Victim recall"},
            color_discrete_map={"ABR": "#2878B5", "ABR + scale": "#38A6A5", "ROI-v2": "#F28E2B"},
            text=view["victim_recall"].map(lambda x: f"{x:.1%}"),
        )
        fig.update_yaxes(tickformat=".0%", rangemode="tozero")
        fig.update_layout(showlegend=False)
        st.plotly_chart(fig, width="stretch")
        st.caption("This selector displays previously measured sweep results. It does not re-run YOLO or simulate new frames.")

elif section == "Network conditions":
    st.markdown("### What happens when packets are delayed or lost?")
    st.caption("Stage 3 simulates packet delivery, frame deadlines, and independent or bursty loss.")
    show_chart("fig_s3_network.png", "Network experiment summary. Gilbert-Elliott models bursty packet loss.")
    network = read_csv("s3_network.csv")
    if not network.empty:
        condition = st.selectbox("Loss model", ["bernoulli", "gilbert"])
        filtered = network[(network["loss_model"].isin(["none", condition]))]
        chart = filtered.groupby(["method", "loss_rate"], as_index=False)["victim_recall"].mean()
        chart["loss_rate_pct"] = chart["loss_rate"] * 100
        fig = px.line(
            chart, x="loss_rate_pct", y="victim_recall", color="method", markers=True,
            title=f"Mean recall under {condition} packet loss",
            labels={"loss_rate_pct": "Packet loss (%)", "victim_recall": "Victim recall", "method": "Method"},
        )
        fig.update_yaxes(tickformat=".0%")
        st.plotly_chart(fig, width="stretch")
    st.warning("The simulator assumes packets can be decoded independently. Plain JPEG normally needs complete-frame data, so this is a simplifying network model.")

elif section == "Browser results":
    st.markdown("### How many small swimmers did the receiver find?")
    study = read_csv("proposal_val_fast.csv")
    if study.empty:
        st.warning("Restore results/proposal_val_fast.csv to see the browser comparison.")
        st.stop()
    st.caption("40 photos, 196 labelled swimmers, 167 small. Fast scan, every photo, zero loss.")
    st.write("For each photo, ABR-fit compresses the whole image using the actual number of "
             "bytes used by ROI-v3 as its limit. JPEG quality steps leave some bytes unused.")
    methods = study[study.method.isin(["ROI-v3", "ABR-fit"])].copy()
    controls = read_csv("margin_val_fast.csv")
    if not controls.empty:
        st.write("ABR-full can use the whole limit. Fixed keeps the same tile encoder and gives "
                 "all candidates half the available padding. Fixed found as many or slightly more "
                 "small swimmers than ROI-v3 on these photos.")
        extra = controls[controls.method.isin(["ABR-full", "Fixed"])]
        methods = pd.concat([methods, extra], ignore_index=True).sort_values("budget", kind="stable")
    st.dataframe(methods[["budget", "method", "meanKB", "savedPct", "smallTP", "smallRecall", "recall", "precision"]]
                 .rename(columns={"budget": "Limit (KB)", "method": "Method", "meanKB": "Mean KB",
                                  "savedPct": "Saved (%)", "smallTP": "Found / 167", "smallRecall": "Small recall (%)",
                                  "recall": "Recall (%)", "precision": "Precision (%)"}), hide_index=True)
    fig = px.bar(methods, x="budget", y="smallRecall", color="method", barmode="group",
                 labels={"budget": "Frame limit (KB)", "smallRecall": "Small swimmer recall (%)", "method": "Method"})
    fig.update_xaxes(type="category")
    fig.update_yaxes(range=[0, 100])
    st.plotly_chart(fig, width="stretch")
    st.caption("Small means the longest box side is at most 3.5% of the longest image side. "
               "Savings are relative to the input JPEGs. Images from one flight may repeat swimmers.")

else:
    st.markdown("### A simple 3-minute project demonstration")
    st.markdown(
        "1. **Set the problem (30 sec):** a rescue drone has a changing, low-capacity connection. "
        "Ask: should every pixel get equal priority?\n"
        "2. **Show the idea (45 sec):** ABR picks JPEG quality for the whole frame. ROI-v2 runs a "
        "scout pass, marks likely swimmer tiles, sends those at higher quality, and reduces "
        "background detail to fit the budget.\n"
        "3. **Use this dashboard (60 sec):** show the trace comparison, then use **Choose a bandwidth** "
        "to compare methods at 0.35× or 0.5× budget. Point out recall and over-budget frames.\n"
        "4. **Close honestly (30 sec):** ROI-v2 has higher average recall at lower mean bytes in these "
        "experiments; discuss the independent-packet assumption and the need to evaluate on real links."
    )
    st.markdown("### Examples from the experiments")
    one, two = st.columns(2)
    with one:
        show_chart("fig_s3_roi_demo.png", "Example of the proposed ROI-v2 encoder.")
    with two:
        show_chart("fig_baseline_detection_demo.png", "Baseline detector predictions on validation images.")
    st.markdown("### What is live, and what is precomputed?")
    st.markdown(
        "This dashboard reads saved CSVs and figures. Use python src/run.py all to rerun the "
        "Python experiments on a prepared dataset. The linked Lab runs the browser models on your device."
    )

st.divider()
st.caption("Saved results from the Python and browser experiments. See the README for the setup and limitations.")
