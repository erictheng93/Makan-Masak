// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import FeedbackDetail from "./FeedbackDetail.vue";
import type { FeedbackItem } from "@/composables/useFeedback";

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    t: (key: string) => key,
    locale: ref("zh-TW"),
  }),
}));

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({
    user: { id: 99, role: 0 },
  }),
}));

const actions = vi.hoisted(() => ({
  addResponse: vi.fn(),
  updateStatus: vi.fn(),
  updateResponse: vi.fn(),
  deleteResponse: vi.fn(),
  updateFeedback: vi.fn(),
  deleteFeedback: vi.fn(),
}));
vi.mock("@/composables/useFeedback", () => ({ useFeedback: () => actions }));

const confirm = vi.hoisted(() => vi.fn());
vi.mock("@makanmasak/shared/composables/useConfirmModal", () => ({
  useConfirmModal: () => ({ confirm }),
}));

const baseFeedback: FeedbackItem = {
  id: 5,
  restaurantId: "restaurant-1",
  userId: "019469a1-0010-7000-8000-000000000010",
  category: "bug_report",
  priority: "high",
  status: "open",
  relatedModule: "orders",
  subject: "Order screen freezes",
  description: "The order screen freezes during checkout.",
  attachmentUrls: [],
  createdAt: "2026-06-07T00:00:00.000Z",
  updatedAt: "2026-06-07T00:00:00.000Z",
  resolvedAt: null,
  resolvedBy: null,
  user: {
    id: "019469a1-0010-7000-8000-000000000010",
    username: "owner",
    fullName: "Shop Owner",
  },
  restaurant: { id: "restaurant-1", name: "Test Restaurant" },
  responses: [],
};

describe("FeedbackDetail", () => {
  it("renders attachment links only for safe http URLs", () => {
    const wrapper = mount(FeedbackDetail, {
      props: {
        feedback: {
          ...baseFeedback,
          attachmentUrls: [
            "https://cdn.example.test/feedback.png",
            "http://cdn.example.test/log.txt",
            "javascript:alert(document.domain)",
            "data:text/html,<script>alert(1)</script>",
          ],
        },
      },
    });

    const hrefs = wrapper
      .get("[data-testid='feedback-attachments']")
      .findAll("a")
      .map((link) => link.attributes("href"));

    expect(hrefs).toEqual([
      "https://cdn.example.test/feedback.png",
      "http://cdn.example.test/log.txt",
    ]);
  });

  beforeEach(() => vi.clearAllMocks());

  it.each([
    ["feedback.deleteFeedback", "deleteFeedback", [5]],
    ["feedback.deleteReply", "deleteResponse", [5, 31]],
  ] as const)("asks before %s", async (label, action, args) => {
    const wrapper = mount(FeedbackDetail, {
      props: {
        feedback: {
          ...baseFeedback,
          responses: [
            {
              id: 31,
              feedbackId: 5,
              userId: baseFeedback.userId,
              message: "Looking at it",
              isInternal: false,
              createdAt: baseFeedback.createdAt,
            },
          ],
        },
      },
    });
    const button = wrapper.get(`button[aria-label="${label}"]`);

    confirm.mockResolvedValueOnce(false);
    await button.trigger("click");
    await flushPromises();
    expect(actions[action]).not.toHaveBeenCalled();

    confirm.mockResolvedValueOnce(true);
    await button.trigger("click");
    await flushPromises();
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(actions[action]).toHaveBeenCalledOnce();
    expect(actions[action]).toHaveBeenCalledWith(...args);
  });

  it("counts an unsent reply as unsaved", async () => {
    const wrapper = mount(FeedbackDetail, {
      props: { feedback: baseFeedback },
    });
    const dirty = () => (wrapper.vm as unknown as { isDirty: boolean }).isDirty;
    expect(dirty()).toBe(false);

    await wrapper.get("textarea").setValue("Still broken");
    expect(dirty()).toBe(true);
  });
});
